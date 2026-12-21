const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const connections = {
  grid_auxiliary_1: ['grid', 'auxiliary_1'],
  grid_auxiliary_2: ['grid', 'auxiliary_2'],
  grid_main: ['grid', 'main'],
  grid_home: ['grid', 'home'],
  auxiliary_1_main: ['auxiliary_1', 'main'],
  auxiliary_2_main: ['auxiliary_2', 'main'],
  main_home: ['main', 'home']
};
const scenarios = {
  grid: {
    values: [1120, 150, 100, 80, 0, 0, 0, 'on'],
    active: ['grid_auxiliary_1', 'grid_auxiliary_2', 'grid_main', 'grid_home']
  },
  auxiliary: {
    values: [0, 0, 0, 0, 120, 90, 430, 'off'],
    active: ['auxiliary_1_main', 'auxiliary_2_main', 'main_home']
  },
  battery: {
    values: [0, 0, 0, 0, 0, 0, 430, 'off'],
    active: ['main_home']
  }
};

const nearBorder = ({ x, y }, { left, top, right, bottom }) => {
  const tolerance = .35;
  return x >= left - tolerance && x <= right + tolerance &&
    y >= top - tolerance && y <= bottom + tolerance &&
    Math.min(Math.abs(x - left), Math.abs(x - right), Math.abs(y - top), Math.abs(y - bottom)) <= tolerance;
};
const inside = ({ x, y }, { left, top, right, bottom }) =>
  x > left + .4 && x < right - .4 && y > top + .4 && y < bottom - .4;

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<!doctype html><body style="margin:0;font-family:Arial"><div id="host"></div>');
    await page.addScriptTag({ path: path.join(__dirname, '..', 'suris-ecoflow-flow-card.js') });
    await page.evaluate(() => {
      const tag = 'suris-ecoflow-flow-card';
      window.card = document.createElement(tag);
      window.config = {
        type: 'custom:' + tag,
        grid: { power: 'sensor.grid', available_entity: 'binary_sensor.grid' },
        main: { name: 'DELTA 2 Max', ac_input_power: 'sensor.main_ac', home_feed_power: 'sensor.home_out' },
        auxiliary_1: { name: 'DELTA Max 2000', ac_input_power: 'sensor.a_in', ac_output_power: 'sensor.a_out' },
        auxiliary_2: { name: 'RIVER Max', input_power: 'sensor.b_in', output_power: 'sensor.b_out' },
        consumers: [{ id: 'load', name: 'Load', power: 'sensor.load' }],
        language: 'en'
      };
      document.querySelector('#host').append(card);
    });
    let checked = 0;
    for (const width of [320, 390, 768, 1150]) {
      await page.setViewportSize({ width, height: 900 });
      for (const layout of ['classic', 'sideflow']) {
        for (const [show1, show2] of [[true, true], [false, true], [true, false], [false, false]]) {
          for (const [scenario, { values, active }] of Object.entries(scenarios)) {
            const label = `${layout}, ${width}px, XT60 ${Number(show1)}/${Number(show2)}, ${scenario}`;
            const measurement = await page.evaluate(async ({ layout, show1, show2, values, scenario }) => {
              const [grid, mainAc, in1, in2, out1, out2, home, available] = values;
              const main = { ...config.main, show_xt60_1: show1, show_xt60_2: show2 };
              if (show1 || scenario !== 'battery') main.solar_input_power = 'sensor.pv1';
              if (show2 || scenario !== 'battery') main.solar_input_power_2 = 'sensor.pv2';
              card.setConfig({ ...config, main, appearance: { layout } });
              const samples = {
                'sensor.grid': grid, 'sensor.main_ac': mainAc, 'sensor.a_in': in1, 'sensor.b_in': in2,
                'sensor.a_out': out1, 'sensor.b_out': out2, 'sensor.home_out': home,
                'binary_sensor.grid': available, 'sensor.pv1': out1, 'sensor.pv2': out2, 'sensor.load': 60
              };
              card.hass = { states: Object.fromEntries(Object.entries(samples).map(([id, value]) => [id, { state: String(value) }])) };
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              const root = card.shadowRoot;
              const frame = root.querySelector('.diagram').getBoundingClientRect();
              const nodes = Object.fromEntries([...root.querySelectorAll('.node')].map(node => {
                const r = node.getBoundingClientRect();
                return [node.dataset.key, { left: r.left - frame.left, top: r.top - frame.top, right: r.right - frame.left, bottom: r.bottom - frame.top }];
              }));
              const paths = [...root.querySelectorAll('.flow')].map(flow => {
                const track = flow.querySelector('.flow-track');
                const dashes = flow.querySelector('.flow-dashes');
                const length = track.getTotalLength();
                return {
                  name: flow.dataset.flow, length,
                  active: flow.classList.contains('active'),
                  visible: getComputedStyle(dashes).visibility === 'visible',
                  matchingPath: dashes.getAttribute('d') === track.getAttribute('d'),
                  running: flow._animations.some(animation => animation.playState === 'running' && animation.playbackRate > 0),
                  samples: Array.from({ length: 61 }, (_, index) => {
                    const { x, y } = track.getPointAtLength(length * index / 60);
                    return { x, y };
                  })
                };
              });
              const ports = ['solar_1', 'solar_2'].map(field => getComputedStyle(root.querySelector(`.main .${field}`)).display !== 'none');
              return { nodes, paths, ports, width: frame.width, height: frame.height };
            }, { layout, show1, show2, values, scenario });
            assert.deepEqual(measurement.ports, [show1, show2], label);
            const byName = Object.fromEntries(measurement.paths.map(flow => [flow.name, flow]));
            for (const [name, [source, target]] of Object.entries(connections)) {
              const flow = byName[name];
              assert(flow, `${label}: missing ${name}`);
              assert(nearBorder(flow.samples[0], measurement.nodes[source]), `${label}: detached source for ${name}`);
              assert(nearBorder(flow.samples.at(-1), measurement.nodes[target]), `${label}: detached target for ${name}`);
            }
            const consumer = byName.home_consumer_load;
            assert(consumer, `${label}: missing consumer flow`);
            if (layout === 'sideflow') assert(nearBorder(consumer.samples[0], measurement.nodes.home), `${label}: detached consumer source`);
            assert(nearBorder(consumer.samples.at(-1), measurement.nodes['consumer:load']), `${label}: detached consumer target`);
            const expected = [...active, 'home_consumer_load'];
            if (layout === 'classic') expected.push('home_row_lower');
            assert.deepEqual(measurement.paths.filter(flow => flow.active).map(flow => flow.name).sort(), expected.sort(), label);
            for (const flow of measurement.paths) {
              assert(flow.length > 0 && Number.isFinite(flow.length), `${label}: invalid length for ${flow.name}`);
              assert.equal(flow.visible, flow.active, `${label}: flow visibility for ${flow.name}`);
              assert.equal(flow.running, flow.active, `${label}: flow animation for ${flow.name}`);
              assert(flow.matchingPath, `${label}: animation follows a different path for ${flow.name}`);
              for (const point of flow.samples) {
                assert(point.x >= -.35 && point.x <= measurement.width + .35 && point.y >= -.35 && point.y <= measurement.height + .35, `${label}: clipped ${flow.name}`);
                const endpoints = connections[flow.name] ?? ['home', 'consumer:load'];
                for (const [nodeName, rect] of Object.entries(measurement.nodes)) {
                  if (!endpoints.includes(nodeName)) assert(!inside(point, rect), `${label}: ${flow.name} crosses the ${nodeName} block`);
                }
              }
            }
            checked++;
          }
        }
      }
    }
    assert.deepEqual(errors, []);
    console.log(`PASS: ${checked} XT60 visibility, layout, viewport and power-source combinations. SVG endpoints, animation, route visibility and consumer connection verified.`);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
