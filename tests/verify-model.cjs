const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const source = fs.readFileSync(path.resolve(__dirname, '../suris-ecoflow-flow-card.js'), 'utf8');
const registry = new Map();
const context = { HTMLElement: class {}, window: {}, console: { info() {} }, customElements: { get: key => registry.get(key), define: (key, value) => registry.set(key, value) } };
vm.createContext(context);
vm.runInContext(source.replace('  class SurisEcoFlowFlowCard extends HTMLElement {', '  globalThis.api = { model, merge, readNumber, flowSpeed, selectConsumers };\n  class SurisEcoFlowFlowCard extends HTMLElement {'), context);
const { model, merge, readNumber, flowSpeed, selectConsumers } = context.api;
const config = merge({grid:{power:'sensor.grid',available_entity:'binary_sensor.grid',available_state:'on'},auxiliary_1:{ac_input_power:'sensor.a_in',ac_output_power:'sensor.a_out'},auxiliary_2:{input_power:'sensor.b_in',output_power:'sensor.b_out'},main:{input_power:'sensor.m_in',output_power:'sensor.m_out',ac_input_power:'sensor.m_ac',solar_input_power:'sensor.m_pv'},home:{power:'sensor.home',source_entity:'binary_sensor.source',grid_state:'on',main_state:'off'}});
const states = {};
const set = (id, value, unit='W') => states[id] = {state:String(value),attributes:{unit_of_measurement:unit}};
const flow = () => JSON.parse(JSON.stringify(model(config,states).flows));
set('sensor.grid',0);set('binary_sensor.grid','off');set('binary_sensor.source','off');
set('sensor.a_in',0);set('sensor.b_in',0);set('sensor.a_out',150);set('sensor.b_out',200);
set('sensor.m_in',.33,'kW');set('sensor.m_ac',0);set('sensor.m_pv',330);set('sensor.m_out',320);set('sensor.home',320);
assert.deepEqual(flow(),{grid_auxiliary_1:false,grid_auxiliary_2:false,grid_main:false,auxiliary_1_main:true,auxiliary_2_main:true,home_auxiliary_2:false,grid_home:false,main_home:true});
assert.equal(model(config,states).main.solar_1,330);
assert.equal(model(config,states).main.input,undefined);
assert.equal(config.main.input_power,undefined);
assert.equal(config.home.power,undefined);
set('sensor.m_out',0);set('sensor.grid',1000);set('binary_sensor.source','on');set('binary_sensor.grid','on');set('sensor.a_in',100);set('sensor.b_in',200);set('sensor.m_ac',300);
assert(flow().grid_home);assert(!flow().main_home);assert(flow().grid_main);assert(flow().grid_auxiliary_1);assert(flow().grid_auxiliary_2);
for(const state of ['unknown','unavailable','unexpected','']){set('binary_sensor.grid',state);assert(flow().grid_home);assert(!flow().main_home)}
set('binary_sensor.grid','on');set('sensor.m_pv','unavailable');assert(flow().auxiliary_1_main);assert(flow().auxiliary_2_main);
set('sensor.m_ac','unavailable');assert(!flow().grid_main);assert.equal(model(config,states).main.ac,null);
set('sensor.a_in','unknown');assert(!flow().grid_auxiliary_1);
set('sensor.m_ac',3);assert(!flow().grid_main);set('sensor.m_ac',3.01);assert(flow().grid_main);
set('sensor.m_ac',100);set('sensor.m_pv',200);assert.equal(model(config,states).main.ac,100);assert.equal(model(config,states).main.solar_1,200);
set('sensor.m_pv','unavailable');assert.equal(model(config,states).main.ac,100);assert.equal(model(config,states).main.solar_1,null);
set('sensor.m_pv',2,'kWh');assert.equal(model(config,states).main.solar_1,null);
set('sensor.m_ac',1000,'mW');assert.equal(model(config,states).main.ac,1);
set('sensor.m_ac',.001,'MW');assert.equal(model(config,states).main.ac,1000);
set('sensor.a_in','');assert.equal(readNumber(states,'sensor.a_in',true),null);
set('sensor.a_in',-10);assert(!flow().grid_auxiliary_1);
set('sensor.m_out',320);set('binary_sensor.grid','off');assert(flow().main_home);
assert.doesNotThrow(()=>merge({home:{grid_state:'on',main_state:'on'}}));
assert.throws(()=>merge({appearance:{threshold:-1}}));assert.throws(()=>merge({appearance:{duration:0}}));assert.throws(()=>merge({appearance:{grid_color:'red'}}));
set('sensor.m_out',0);set('binary_sensor.source','on');set('binary_sensor.grid','on');set('sensor.grid',1,'kW');
set('sensor.a_in',100);set('sensor.b_in',200);set('sensor.m_ac',300);
assert.equal(model(config,states).home.power,400);assert.equal(model(config,states).home.power_origin,'grid_balance');
assert(flow().grid_home);assert(!flow().main_home);
set('sensor.b_in','unavailable');assert.equal(model(config,states).home.power,600);assert(flow().grid_home);
for(const value of ['unavailable','unknown','']){set('sensor.a_in',value);set('sensor.b_in',value);set('sensor.m_ac',value);assert.equal(model(config,states).home.power,1000);assert(flow().grid_home);assert(!flow().grid_main)}
set('sensor.grid','unavailable');assert.equal(model(config,states).home.power,null);assert(!flow().grid_home);
set('sensor.grid',1000);set('sensor.a_in',100);set('sensor.m_ac',300);
set('sensor.b_in',200);set('sensor.grid',100);assert.equal(model(config,states).home.power,0);assert(!flow().grid_home);
set('binary_sensor.grid','off');set('sensor.m_out',320);assert.equal(model(config,states).home.power,320);assert(flow().main_home);
config.main.home_feed_power='sensor.feed';set('sensor.feed',275);assert.equal(model(config,states).home.power,275);
set('sensor.feed','unavailable');assert.equal(model(config,states).home.power,0);assert(!flow().main_home);
set('binary_sensor.grid','unexpected');assert.equal(model(config,states).home.power,0);assert(!flow().main_home);assert(!flow().grid_home);
config.main.home_feed_power='sensor.m_out';
set('sensor.m_out',320);
for(const value of ['on','off','unknown','unavailable','unexpected','']){set('binary_sensor.grid',value);assert.equal(model(config,states).home.source,'main');assert(flow().main_home)}
config.grid.available_state='off';assert.equal(model(config,states).home.source,'main');
config.grid.available_state='on';delete config.grid.available_entity;assert.equal(model(config,states).home.source,'main');
// Optional grid sensor and independent output-based detection, including stale grid states.
const automatic=merge({grid:{power:'sensor.grid'},main:{output_power:'sensor.output',ac_input_power:'sensor.ac'},auxiliary_1:{ac_input_power:'sensor.charge'},home:{}});
const autoStates={};
const autoSet=(id,value,unit='W')=>autoStates[id]={state:String(value),attributes:{unit_of_measurement:unit}};
const auto=()=>model(automatic,autoStates);
autoSet('sensor.grid',1000);autoSet('sensor.output',320);autoSet('sensor.ac',200);autoSet('sensor.charge',100);
assert.equal(automatic.home.source_mode,undefined);assert.equal(auto().home.source,'main');assert.equal(auto().home.power,320);
assert(auto().flows.main_home);assert(!auto().flows.grid_home);assert(auto().flows.grid_main);assert(auto().flows.grid_auxiliary_1);
autoSet('sensor.output',0);assert.equal(auto().home.source,'grid');assert.equal(auto().home.power,700);assert(auto().flows.grid_home);assert(!auto().flows.main_home);
autoSet('sensor.output',3);assert.equal(auto().home.source,'grid');autoSet('sensor.output',3.01);assert.equal(auto().home.source,'main');
autoSet('sensor.output',.32,'kW');assert.equal(auto().home.power,320);
for(const value of ['unavailable','unknown','',-1]){autoSet('sensor.output',value);assert.equal(auto().home.source,'grid');assert(!auto().flows.main_home);assert(auto().flows.grid_home)}
autoSet('sensor.output',320,'kWh');assert.equal(auto().home.source,'grid');
automatic.main.home_feed_power='sensor.feed';autoSet('sensor.output',1000);autoSet('sensor.feed',0);assert.equal(auto().home.source,'grid');
autoSet('sensor.feed',275);assert.equal(auto().home.source,'main');assert.equal(auto().home.power,275);
autoSet('sensor.feed','unavailable');assert.equal(auto().home.source,'grid');assert(!auto().flows.main_home);assert(auto().flows.grid_home);
for(const value of [0,3,'unavailable','unknown','']){autoSet('sensor.grid',value);assert.equal(auto().home.source,'unknown');assert(!auto().flows.grid_home);assert(!auto().flows.main_home)}
autoSet('sensor.grid',258);autoSet('sensor.ac','unavailable');autoSet('sensor.charge',0);assert.equal(auto().home.power,258);assert(auto().flows.grid_home);
autoSet('sensor.charge',50);assert.equal(auto().home.power,208);
autoSet('sensor.grid',1000);autoSet('sensor.ac',200);autoSet('sensor.charge',100);
automatic.grid.available_entity='binary_sensor.grid';autoSet('sensor.feed',275);
for(const value of ['on','off','unavailable','unexpected']){autoSet('binary_sensor.grid',value);assert.equal(auto().home.source,'main');assert(auto().flows.main_home);assert(!auto().flows.grid_home)}
autoSet('binary_sensor.grid','off');assert.equal(auto().grid.availability,'absent');assert(auto().flows.grid_main);assert(auto().flows.grid_auxiliary_1);
autoSet('binary_sensor.grid','on');assert.equal(auto().grid.availability,'available');assert(auto().flows.grid_main);
automatic.grid.available_state='off';assert.equal(auto().grid.availability,'absent');autoSet('binary_sensor.grid','off');assert.equal(auto().grid.availability,'available');
automatic.grid.available_state='on';
automatic.home.source_mode='grid'; // Even an unnormalized legacy config cannot restore dependence.
for(const value of ['on','off','unavailable']){autoSet('binary_sensor.grid',value);assert.equal(auto().home.source,'main');assert(auto().flows.main_home);assert(auto().flows.grid_main)}
autoSet('sensor.feed',0);
const expectedFlows=JSON.stringify(auto().flows);
for(const value of ['on','off','unknown','unavailable','unexpected','']){autoSet('binary_sensor.grid',value);assert.equal(auto().home.source,'grid');assert.equal(JSON.stringify(auto().flows),expectedFlows);assert(auto().flows.grid_home)}
delete automatic.grid.available_entity;autoSet('sensor.feed',275);assert.equal(auto().home.source,'main');assert.equal(auto().grid.availability,'not_configured');
for(const source_mode of [undefined,'grid','output','invalid'])assert.equal(merge({grid:{available_entity:'binary_sensor.grid'},home:{source_mode}}).home.source_mode,undefined);
console.log('PASS: optional grid sensor, independent output source mode, dedicated home feed precedence, unavailable source, exact threshold, charging and outage status.');
const gridOnly=merge({grid:{power:'sensor.grid',available_entity:'binary_sensor.grid'},main:{output_power:'sensor.idle'}});set('sensor.idle',0);
set('binary_sensor.grid','on');set('sensor.grid',285);assert.equal(model(gridOnly,states).home.power,285);assert(model(gridOnly,states).flows.grid_home);
gridOnly.auxiliary_1.ac_input_power='sensor.a_in';set('sensor.a_in',50);assert.equal(model(gridOnly,states).home.power,235);
set('sensor.a_in',0);assert.equal(model(gridOnly,states).home.power,285);
set('sensor.a_in',-10);assert.equal(model(gridOnly,states).home.power,285);
const blank=model(merge({}),{});assert(Object.values(blank.flows).every(value=>!value));
const ports=merge({main:{ac_input_power:'sensor.ac',solar_input_power:'sensor.pv1',solar_input_power_2:'sensor.pv2'},auxiliary_1:{ac_output_power:'sensor.out2'},auxiliary_2:{output_power:'sensor.out3'}});
assert.equal(ports.main.show_xt60_1, true);
assert.equal(ports.main.show_xt60_2, true);
assert.equal(merge({ main: { show_xt60_1: false } }).main.show_xt60_1, false);
assert.equal(merge({ main: { show_xt60_2: false } }).main.show_xt60_2, false);
assert.throws(() => merge({ main: { show_xt60_1: 'false' } }), /main\.show_xt60_1 must be a boolean/);
assert.throws(() => merge({ main: { show_xt60_2: 'false' } }), /main\.show_xt60_2 must be a boolean/);
const portStates={'sensor.ac':{state:'100'},'sensor.pv1':{state:'.2',attributes:{unit_of_measurement:'kW'}},'sensor.pv2':{state:'150'},'sensor.out2':{state:'350'},'sensor.out3':{state:'0'}};
let portModel=model(ports,portStates);assert.equal(portModel.main.solar_1,200);assert.equal(portModel.main.solar_2,150);assert.equal(portModel.main.ac,100);
assert(portModel.flows.auxiliary_1_main);assert(!portModel.flows.auxiliary_2_main);
portStates['sensor.pv1'].state='unavailable';portModel=model(ports,portStates);assert.equal(portModel.main.ac,100);assert.equal(portModel.main.solar_1,null);assert.equal(portModel.main.solar_2,150);assert(portModel.flows.auxiliary_1_main);
portStates['sensor.pv1'].state='0';portStates['sensor.pv2'].state='0';portStates['sensor.out2'].state='0';portStates['sensor.out3'].state='350';portModel=model(ports,portStates);assert(!portModel.flows.auxiliary_1_main);assert(portModel.flows.auxiliary_2_main);
delete ports.main.solar_input_power;
portStates['sensor.pv2'].state='150';
assert.equal(model(ports,portStates).main.solar_1,null);
assert.equal(model(ports,portStates).main.solar_2,150);
const previousColors=merge({appearance:{solar_color:'#123456'}});assert.equal(previousColors.appearance.auxiliary_1_color,'#123456');assert.equal(previousColors.appearance.auxiliary_2_color,'#123456');
const separateColors=merge({appearance:{solar_color:'#123456',auxiliary_2_color:'#ff8800'}});assert.equal(separateColors.appearance.auxiliary_1_color,'#123456');assert.equal(separateColors.appearance.auxiliary_2_color,'#ff8800');
assert.throws(()=>merge({appearance:{auxiliary_2_color:'not-a-color'}}));
assert.equal(merge({title:undefined,main:{name:undefined},appearance:{main_color:'',duration:undefined,threshold:''}}).title,'Енергопотоки');
assert.equal(merge({main:{name:''}}).main.name,'Головна EcoFlow');
assert.equal(merge({appearance:{main_color:'',duration:undefined,threshold:''}}).appearance.main_color,'#27d9d5');
assert.equal(merge({appearance:{duration:undefined,threshold:''}}).appearance.duration,3);
assert.equal(merge({appearance:{solar_color:'',auxiliary_1_color:''}}).appearance.auxiliary_1_color,'#ffcc42');
assert.equal(merge({appearance:{main_color:'#f00'}}).appearance.main_color,'#f00');
assert.equal(context.window.customCards.length,1);
// Speed follows each route's own wattage, not grid total or a station's XT60 input.
const speedConfig=merge({grid:{power:'sensor.grid',available_entity:'binary_sensor.grid'},auxiliary_1:{input_power:'sensor.a_in',grid_charge_power:'sensor.a_charge',output_power:'sensor.a_transfer',transfer_power:'sensor.a_unused_transfer'},auxiliary_2:{input_power:'sensor.b_in',output_power:'sensor.b_out'},main:{ac_input_power:'sensor.m_ac',output_power:'sensor.m_out',solar_input_power:'sensor.m_pv'}});
set('sensor.m_out',0);set('binary_sensor.grid','on');set('sensor.grid',1000);set('sensor.a_in',900);set('sensor.a_charge',50);set('sensor.a_out',1000);set('sensor.a_transfer',.15,'kW');set('sensor.b_in',200);set('sensor.b_out',80);set('sensor.m_ac',300);set('sensor.m_pv',600);
assert.deepEqual(JSON.parse(JSON.stringify(model(speedConfig,states).flow_power)),{grid_auxiliary_1:50,grid_auxiliary_2:200,grid_main:300,auxiliary_1_main:150,auxiliary_2_main:80,home_auxiliary_2:null,grid_home:450,main_home:450});
set('binary_sensor.grid','off');set('sensor.m_out',700);assert.equal(model(speedConfig,states).flow_power.main_home,700);
assert.equal(model(speedConfig,states).flow_power.grid_auxiliary_1,50);
assert.equal(model(speedConfig,states).flow_power.auxiliary_1_main,150);
for(const value of [null,undefined,NaN,Infinity,-10,0])assert.equal(flowSpeed(value,3),0);
const speeds=[3.1,10,50,100,500,1000,2400,1000000].map(w=>flowSpeed(w,3));
assert(speeds.every((speed,i)=>Number.isFinite(speed)&&speed>0&&(i===0||speed>speeds[i-1])));
assert(speeds.at(-1)<120);assert.equal(flowSpeed(100,3),100/3);
assert.equal(flowSpeed(500,6),flowSpeed(500,3)/2);
vm.runInContext(source,context);assert.equal(context.window.customCards.length,1);
console.log('PASS: flow topology, per-flow wattage and bounded speed, mutually exclusive home source, unknown states, grid availability, independent transfer flows, two solar ports, color migration, missing data, unit conversion, exact threshold, independent physical ports, computed home power, input validation, duplicate registration.');


const legacy = {
  grid: { power: 'sensor.grid' },
  auxiliary_1: { input_power: 'sensor.delta_max_total_in_power', output_power: 'sensor.delta_max_ac_out_power' },
  main: { input_power: 'sensor.main_total', ac_input_power: 'sensor.main_ac', solar_input_power: 'sensor.main_pv', output_power: 'sensor.main_out' },
  home: { power: 'sensor.old_home', voltage: 'sensor.home_voltage' }
};
const migrated = merge(legacy);
assert.equal(migrated.auxiliary_1.ac_input_power,'sensor.delta_max_ac_in_power');
assert.equal(migrated.auxiliary_1.ac_output_power,'sensor.delta_max_ac_out_power');
assert.equal(migrated.auxiliary_1.input_power,undefined);
assert.equal(migrated.auxiliary_1.output_power,undefined);
assert.equal(migrated.main.home_feed_power,'sensor.main_out');
assert.equal(migrated.main.output_power,undefined);
assert.equal(migrated.main.input_power,undefined);
assert.equal(migrated.home.power,undefined);
assert.equal(migrated.home.voltage,'sensor.home_voltage');
assert.deepEqual(merge(migrated),migrated);
assert.equal(legacy.auxiliary_1.input_power,'sensor.delta_max_total_in_power');
assert.equal(merge({auxiliary_1:{input_power:'sensor.unidentified_input'}}).auxiliary_1.ac_input_power,undefined);
assert.equal(merge({auxiliary_1:{input_power:'sensor.delta_max_ac_in_power'}}).auxiliary_1.ac_input_power,'sensor.delta_max_ac_in_power');

set('sensor.grid',2067);
set('sensor.main_ac',300);
set('sensor.main_pv',100);
set('sensor.main_total',400);
set('sensor.main_out',0);
set('sensor.delta_max_total_in_power',900);
set('sensor.delta_max_ac_in_power',187);
set('sensor.delta_max_ac_out_power',120);
set('sensor.old_home',999);
let readings = model(migrated,states);
assert.equal(readings.main.ac,300);
assert.equal(readings.main.solar_1,100);
assert.equal(readings.auxiliary_1.own_grid_power,67);
assert.equal(readings.flow_power.grid_auxiliary_1,187);
assert.equal(readings.flow_power.auxiliary_1_main,120);
assert.equal(readings.home.power,1580);
set('sensor.main_out',320);
set('sensor.delta_max_ac_in_power',0);
readings = model(migrated,states);
assert.equal(readings.auxiliary_1.own_grid_power,null);
assert.equal(readings.home.power,320);
assert(readings.flows.main_home);
set('sensor.delta_max_ac_in_power','unavailable');
readings = model(migrated,states);
assert.equal(readings.auxiliary_1.own_grid_power,null);
assert.equal(readings.flow_power.grid_auxiliary_1,null);
console.log('PASS: physical port migration, full grid draw in Home balance, and Delta Max own grid consumption.');

const homeCharging = merge({
  ...config,
  auxiliary_2: {
    ...config.auxiliary_2, charge_source: 'home', transfer_to_main: false,
    grid_charge_power: 'sensor.b_grid', transfer_power: 'sensor.b_transfer'
  }
});
set('sensor.grid', 1000);
set('sensor.a_in', 100);
set('sensor.m_ac', 200);
set('sensor.m_out', 0);
set('sensor.b_in', 150);
set('sensor.b_grid', 180);
set('sensor.b_out', 28);
set('sensor.b_transfer', 28);
readings = model(homeCharging, states);
assert.equal(readings.home.power, 700);
assert.equal(readings.flow_power.home_auxiliary_2, 150);
assert.equal(readings.flow_power.grid_auxiliary_2, null);
assert.equal(readings.flow_power.auxiliary_2_main, null);
assert.equal(readings.auxiliary_2.output, 28);
assert(readings.flows.grid_home && readings.flows.home_auxiliary_2);
assert(!readings.flows.grid_auxiliary_2 && !readings.flows.auxiliary_2_main);
set('sensor.grid', 0);
set('sensor.m_out', 480);
set('binary_sensor.grid', 'off');
readings = model(homeCharging, states);
assert.equal(readings.home.power, 480);
assert(readings.flows.main_home && readings.flows.home_auxiliary_2);
for (const input of [0, 3, 'unavailable']) {
  set('sensor.b_in', input);
  assert(!model(homeCharging, states).flows.home_auxiliary_2);
}
assert.throws(() => merge({ auxiliary_2: { charge_source: 'unknown' } }));
assert.throws(() => merge({ auxiliary_2: { transfer_to_main: 'false' } }));
console.log('PASS: Home charging on grid and backup, Home power balance, isolated output and missing input.');

const devices = Array.from({length:20},(_,i)=>({id:`load_${i}`,name:`Load ${i}`,power:20-i}));
const ids = result => Array.from(result).filter(Boolean).map(device=>device.id);
assert.deepEqual(ids(selectConsumers(devices)), ['load_0','load_1','load_2','load_3','load_4','load_5']);
const order = ids(selectConsumers(devices));devices[19].power=100;
const replaced = Array.from(selectConsumers(devices,order));
assert.equal(replaced[5].id,'load_19');assert.deepEqual(ids(replaced).slice(0,5),order.slice(0,5));
devices[5].power=100;
assert(ids(selectConsumers(devices,ids(replaced))).includes('load_19'));
const invalid = [null,0,3,-10,NaN,Infinity].map((power,i)=>({id:`bad_${i}`,power}));assert.deepEqual(ids(selectConsumers(invalid)),[]);
assert.equal(merge({}).consumers.length,0);
assert.throws(()=>merge({consumers:Array.from({length:21},()=>({}))}));
const consumerConfig=merge({consumers:[{name:'Kettle',power:'sensor.kettle',color:'#ff8800'}]});set('sensor.kettle',1.2,'kW');
assert.equal(model(consumerConfig,states).consumers[0].power,1200);assert.equal(model(consumerConfig,states).consumers[0].entity,'sensor.kettle');
set('sensor.kettle',1.2,'kWh');assert.equal(model(consumerConfig,states).consumers[0].power,null);
assert.equal(merge({consumers:[{id:'one'},{id:'one'}]}).consumers.length,2);
assert.notEqual(merge({consumers:[{id:'one'},{id:'one'}]}).consumers[0].id,merge({consumers:[{id:'one'},{id:'one'}]}).consumers[1].id);
console.log('PASS: 20-consumer limit, top six selection, stable tie and slot replacement, invalid and inactive readings, independent consumer power units.');

const sparse=Array.from(selectConsumers(devices,order));
for(const device of devices)device.power=0;devices[2].power=50;devices[4].power=25;
const compact=Array.from(selectConsumers(devices,sparse.map(device=>device?.id)));
assert(compact[0]&&compact[1]&&compact.slice(2).every(device=>device===null));
console.log('PASS: lower-first contiguous slots after inactive consumers disappear');

assert.equal(merge({}).appearance.animation, 'dashes');
assert.equal(merge({}).appearance.dot_size, 5);
for (const animation of ['dashes', 'dots', 'arrows', 'pulse', 'single_dot']) assert.equal(merge({appearance:{animation}}).appearance.animation, animation);
assert.throws(()=>merge({appearance:{animation:'unknown_style'}}));
for (const dot_size of [1, 11, 'bad', Infinity]) assert.throws(()=>merge({appearance:{dot_size}}));
console.log('PASS: legacy animation defaults, five styles and bounded dot size.');
