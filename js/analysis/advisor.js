(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util, SU = () => STA.setup;

  const ROLE = {
    arb: { name: 'anti-roll bar', t: ['Stiffen the {a} anti-roll bar', 'Soften the {a} anti-roll bar'], by: '1 step', index: true, intStep: 1 },
    spring: { name: 'springs', t: ['Stiffen the {a} springs', 'Soften the {a} springs'], by: '1 step', index: true },
    thirdSpring: { name: 'third/heave spring', t: ['Stiffen the {a} third (heave) spring', 'Soften the {a} third (heave) spring'], by: '1 step', index: true },
    packers: { name: 'packers / bump stops', t: ['Add {a} packers', 'Remove {a} packers'], by: '1 step', index: true },
    rideHeight: { name: 'ride height', t: ['Raise the {a} ride height', 'Lower the {a} ride height'], by: 'about 1 mm', index: true, units: { mm: 1, cm: 0.1, m: 0.001, in: 0.04 } },
    rearWing: { name: 'rear wing', t: ['Add rear wing', 'Take off rear wing'], by: '1 step', index: true, intStep: 1, fixedAxle: true },
    frontAero: { name: 'front aero', t: ['Add front downforce', 'Take off front downforce'], by: '1 step', index: true, intStep: 1, fixedAxle: true },
    rearAeroPart: { name: 'rear gurney / beam wing', t: ['Add rear gurney or beam wing', 'Take off rear gurney or beam wing'], by: '1 step', fixedAxle: true },
    frontAeroPart: { name: 'front flap gurney / type', t: ['Add front flap gurney or a bigger flap', 'Take off front flap gurney or fit a smaller flap'], by: '1 step', fixedAxle: true },
    aeroTrim: { name: 'aero package', t: ['Fit a higher-downforce aero package', 'Fit a lower-downforce aero package'], by: '1 step' },
    pressure: { name: 'tyre pressure', t: ['Raise the {a} tyre pressures', 'Lower the {a} tyre pressures'], by: 'about 0.5 psi (3–4 kPa)', index: true, indexSteps: 3, units: { kpa: 3.5, psi: 0.5, bar: 0.03 } },
    camber: { name: 'camber', t: ['Reduce negative camber on the {a} wheels', 'Add negative camber on the {a} wheels'], by: '0.2°', units: { deg: 0.2, '°': 0.2 } },
    toe: { name: 'toe', t: ['Add toe-in on the {a} wheels', 'Add toe-out on the {a} wheels'], by: 'one small step' },
    slowBump: { name: 'slow bump damping', t: ['Stiffen the {a} slow bump damping', 'Soften the {a} slow bump damping'], by: '1–2 clicks', index: true, intStep: 1 },
    slowRebound: { name: 'slow rebound damping', t: ['Stiffen the {a} slow rebound damping', 'Soften the {a} slow rebound damping'], by: '1–2 clicks', index: true, intStep: 1 },
    fastBump: { name: 'fast bump damping', t: ['Stiffen the {a} fast bump damping', 'Soften the {a} fast bump damping'], by: '1–2 clicks', index: true, intStep: 1 },
    fastRebound: { name: 'fast rebound damping', t: ['Stiffen the {a} fast rebound damping', 'Soften the {a} fast rebound damping'], by: '1–2 clicks', index: true, intStep: 1 },
    brakeBias: { name: 'brake bias', t: ['Move brake bias forward', 'Move brake bias rearward'], by: '0.5%', units: { '%': 0.5 } },
    brakePressure: { name: 'brake pressure', t: ['Raise brake pressure', 'Lower brake pressure'], by: '1 step', index: true },
    brakeDuct: { name: 'brake ducts', t: ['Close the {a} brake ducts', 'Open the {a} brake ducts'], by: '1 step', index: true },
    diffPreload: { name: 'differential preload', t: ['Increase differential preload', 'Reduce differential preload'], by: '1 step', index: true },
    diffPower: { name: 'differential lock on power', t: ['Increase differential lock on power', 'Reduce differential lock on power'], by: '1 step', index: true },
    diffPlates: { name: 'differential friction plates', t: ['Add differential friction plates', 'Take out differential friction plates'], by: '1 step', index: true },
    diffCoast: { name: 'differential lock off power', t: ['Increase differential lock off power', 'Reduce differential lock off power'], by: '1 step', index: true },
    tc: { name: 'traction control', t: ['Raise traction control', 'Lower traction control'], by: '1 step (towards more intervention)' },
    abs: { name: 'ABS', t: ['Raise ABS', 'Lower ABS'], by: '1 step' },
    engineBraking: { name: 'engine braking', t: ['Increase engine braking', 'Reduce engine braking'], by: '1 step' },
    finalDrive: { name: 'final drive / top gear', t: ['Lengthen the final drive or top gear', 'Shorten the final drive or top gear'], by: '1 step' },
    gear: { name: 'gear ratios', t: ['Fit longer gear ratios', 'Fit shorter gear ratios'], by: '1 step' },
  };

  function titleFor(role, dir, axle) {
    const R = ROLE[role];
    return R.t[dir === '+' ? 0 : 1].replace('{a} ', axle ? axle + ' ' : '').replace(/\s+/g, ' ');
  }
  function labelFor(role, axle) {
    const R = ROLE[role], txt = (axle && !R.fixedAxle ? axle + ' ' : '') + R.name;
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  }

  const FRONT_ONLY = { camber: 1, toe: 1, pressure: 1, frontAero: 1, slowBump: 1, slowRebound: 1, fastBump: 1, fastRebound: 1 };

  const o = (role, axle, dir, effect, cost) => ({ role, axle, dir, effect, cost });
  const beside = (...a) => Object.assign(o(...a), { beside: true });

  const FRONT_WING_COST = 'More drag, and the front runs lower under the load: if it touches down or the wing stalls, the car pushes more. Little changes in slow corners.';

  const HEAVE_FRONT = 'A softer front heave spring lets the downforce pull the nose lower at speed, which moves the aero balance forward.';
  const HEAVE_LOW = 'The front runs lower at speed: only while it stays clear of the ground.';
  const HEAVE_HOLD = 'A stiffer front heave spring holds the nose up at speed, which moves the aero balance rearward.';

  const RULES = {
    'understeer|entry|slow': [
      o('brakeBias', null, '-', 'Shifts braking effort rearward so the front tyres keep more grip for turning in.', 'Too far and the rear becomes nervous under braking.'),
      o('diffCoast', null, '-', 'Lets the rear wheels turn at different speeds off-throttle, so the car rotates more easily.', 'Less stability when lifting or trail-braking.'),
      o('arb', 'front', '-', 'More front grip in roll.', 'Slower response on turn-in.'),
      o('slowBump', 'front', '-', 'Lets weight move onto the front tyres sooner as you brake and turn.', 'More dive under braking.'),
      o('toe', 'front', '-', 'Sharper initial turn-in.', 'More tyre drag and wear on the straights.'),
      beside('diffPlates', null, '-', 'Fewer plates lock the rear axle less off the throttle, so the car turns in more easily.', 'Less stable when lifting; less drive if an inside wheel spins.'),
    ],
    'understeer|entry|fast': [
      o('frontAero', 'front', '+', 'More front downforce moves the aero balance forward for fast turn-in.', FRONT_WING_COST),
      o('rearWing', 'rear', '-', 'Moves aero balance forward and cuts drag.', 'Less rear stability in fast corners and under braking.'),
      o('rideHeight', 'front', '-', 'More rake moves aero balance forward.', 'Front may touch the ground under braking.'),
      o('arb', 'front', '-', 'More front grip in roll.', 'Slower response.'),
      o('thirdSpring', 'front', '-', HEAVE_FRONT, HEAVE_LOW),
    ],
    'understeer|mid|slow': [
      o('arb', 'front', '-', 'More mechanical front grip mid-corner.', 'Slower change of direction.'),
      o('arb', 'rear', '+', 'Moves roll stiffness rearward so the front grips better.', 'Less traction on exit.'),
      o('spring', 'front', '-', 'More mechanical front grip.', 'More dive and a lower front under braking.'),
      o('camber', 'front', '-', 'Larger front contact patch when loaded.', 'Worse braking grip and more inner-edge heat.'),
      o('diffPreload', null, '-', 'Frees the rear axle so the car rotates around the apex.', 'Less stable on entry and less drive off slow corners.'),
      o('rideHeight', 'rear', '+', 'A little more rake shifts grip to the front.', 'Less rear stability.'),
    ],
    'understeer|mid|fast': [
      o('frontAero', 'front', '+', 'More front downforce moves the aero balance forward at speed.', FRONT_WING_COST),
      o('rearWing', 'rear', '-', 'Moves aero balance forward and cuts drag.', 'Less rear grip in every fast corner.'),
      o('rideHeight', 'rear', '+', 'More rake moves aero balance forward.', 'Less rear stability.'),
      o('arb', 'front', '-', 'More front grip in roll.', 'Slower response.'),
      o('thirdSpring', 'front', '-', HEAVE_FRONT, HEAVE_LOW),
    ],
    'understeer|exit|slow': [
      o('arb', 'rear', '+', 'Moves roll stiffness rearward so the front keeps its grip on throttle.', 'Less traction.'),
      o('slowRebound', 'front', '-', 'Lets the front extend so its tyres stay in contact as weight moves rearward.', 'Less platform control. Depends on the car: some guides say the opposite.'),
      o('diffPreload', null, '+', 'More preload helps the rear axle turn the car as the power goes on.', 'More understeer off the throttle on the way in; can snap if the throttle is abrupt.'),
      beside('diffPlates', null, '+', 'More plates lock the rear axle more on the throttle, which helps turn the car on the way out.', 'More understeer off the throttle on the way in; can snap if the throttle is abrupt.'),
      o('diffPower', null, '-', 'On some cars less lock under power stops the rear axle pushing the car straight on.', 'Depends on the car: on others it adds understeer on the throttle. More inside-wheel spin.'),
    ],
    'understeer|exit|fast': [
      o('rearWing', 'rear', '-', 'Moves aero balance forward.', 'Less rear stability.'),
      o('frontAero', 'front', '+', 'More front downforce moves the aero balance forward at speed.', FRONT_WING_COST),
      o('arb', 'rear', '+', 'Moves roll stiffness rearward.', 'Less traction.'),
    ],
    'oversteer|entry|slow': [
      o('brakeBias', null, '+', 'Shifts braking effort forward so the rear stays planted on entry.', 'Too far and the fronts lock or the car will not turn in.'),
      o('diffCoast', null, '+', 'Ties the rear wheels together off-throttle, which steadies the rear.', 'More entry understeer.'),
      o('engineBraking', null, '-', 'Less engine drag on the rear axle when you lift.', 'Slightly longer braking distances.'),
      o('slowRebound', 'rear', '-', 'Keeps the rear tyres loaded as weight moves forward.', 'More pitch.'),
      o('toe', 'rear', '+', 'Rear toe-in steadies the car on entry.', 'More drag and rear tyre heat.'),
      beside('diffPreload', null, '+', 'More preload keeps the rear axle tied together as you lift or trail the brakes, when the engine is neither driving nor braking it.', 'More understeer off the throttle; a little more oversteer as the power goes on.'),
      o('arb', 'front', '+', 'Moves roll stiffness forward.', 'Less front grip mid-corner.'),
      beside('diffPlates', null, '+', 'More plates lock the rear axle more off the throttle, which steadies the rear.', 'More entry understeer; more oversteer on the throttle.'),
    ],
    'oversteer|entry|fast': [
      o('rearWing', 'rear', '+', 'More rear downforce for fast turn-in and braking.', 'More drag.'),
      o('brakeBias', null, '+', 'Steadies the rear under braking.', 'Risk of front locking.'),
      o('rideHeight', 'rear', '-', 'Less rake moves aero balance rearward.', 'Less front bite.'),
      o('thirdSpring', 'front', '+', HEAVE_HOLD, 'Less grip at the front over bumps.'),
    ],
    'oversteer|mid|slow': [
      o('arb', 'rear', '-', 'More mechanical rear grip mid-corner.', 'More understeer.'),
      o('arb', 'front', '+', 'Moves roll stiffness forward.', 'Less front grip.'),
      o('spring', 'rear', '-', 'More mechanical rear grip.', 'More squat; rear may run lower.'),
      o('toe', 'rear', '+', 'Rear toe-in adds stability.', 'More drag and rear tyre heat.'),
      o('rideHeight', 'rear', '-', 'Less rake shifts grip to the rear.', 'Less front bite.'),
    ],
    'oversteer|mid|fast': [
      o('rearWing', 'rear', '+', 'More rear downforce.', 'More drag.'),
      o('rideHeight', 'rear', '-', 'Less rake moves aero balance rearward.', 'Less front bite.'),
      o('arb', 'rear', '-', 'More rear grip in roll.', 'More understeer.'),
      o('thirdSpring', 'front', '+', HEAVE_HOLD, 'Less grip at the front over bumps.'),
    ],
    'oversteer|exit|slow': [
      o('tc', null, '+', 'Cuts power sooner when the rear tyres start to slip.', 'Slower if set too high.'),
      o('arb', 'rear', '-', 'More rear grip as power goes down.', 'More understeer mid-corner.'),
      o('spring', 'rear', '-', 'More traction.', 'More squat.'),
      o('slowBump', 'rear', '-', 'Lets the rear squat and take load as you apply power.', 'Less platform control.'),
      beside('diffPlates', null, '-', 'Fewer plates lock the rear axle less, which makes power oversteer more progressive.', 'More inside-wheel spin; less stable when lifting.'),
      o('diffPower', null, '-', 'Less lock makes power oversteer more progressive.', 'More inside-wheel spin.'),
      o('pressure', 'rear', '-', 'Larger rear contact patch.', 'More tyre heat on long runs.'),
    ],
    'oversteer|exit|fast': [
      o('rearWing', 'rear', '+', 'More rear downforce.', 'More drag.'),
      o('arb', 'rear', '-', 'More rear grip.', 'More understeer.'),
    ],
    'oversteer|exit|power': [
      o('tc', null, '+', 'Cuts power sooner when the rear tyres start to slip. Acts only on the throttle, so the rest of the corner is untouched.', 'Slower if set too high.'),
      o('slowBump', 'rear', '-', 'Lets the rear squat and load its tyres as the power comes in. Acts only while the car settles onto the rear.', 'Less platform control.'),
      o('toe', 'rear', '+', 'Rear toe-in keeps the rear in line as the power goes down.', 'More drag and rear tyre heat; slightly calmer turn-in.'),
      beside('diffPlates', null, '-', 'Fewer plates let the rear break away gradually instead of both tyres letting go together.', 'More inside-wheel spin; less stable when lifting.'),
      o('diffPower', null, '-', 'Less lock lets the rear break away gradually instead of both tyres letting go together.', 'More inside-wheel spin.'),
      o('camber', 'rear', '+', 'A flatter rear tyre puts more of its tread down for traction.', 'A little less rear cornering grip mid-corner.'),
      o('pressure', 'rear', '-', 'Larger rear contact patch.', 'More tyre heat on long runs.'),
      o('arb', 'rear', '-', 'More rear grip as power goes down.', 'More understeer through the whole corner, not only on exit.'),
      o('spring', 'rear', '-', 'More traction.', 'More squat, and more understeer through the whole corner.'),
    ],
    frontLock: [
      o('brakeBias', null, '-', 'Takes braking effort off the front tyres.', 'Rear becomes less stable under braking.'),
      o('brakePressure', null, '-', 'Makes it harder to exceed the tyres with the pedal.', 'Longer pedal effort for the same stop.'),
      o('abs', null, '+', 'More ABS intervention.', 'Slightly longer stops.'),
    ],
    rearLock: [
      o('brakeBias', null, '+', 'Takes braking effort off the rear tyres.', 'Front may lock sooner.'),
      o('engineBraking', null, '-', 'Less engine drag on the rear axle.', 'Slightly longer stops.'),
      o('diffCoast', null, '+', 'Shares braking between the rear wheels.', 'More entry understeer.'),
    ],
    wheelspin: [
      o('tc', null, '+', 'Cuts power when the driven tyres slip.', 'Slower if set too high.'),
      o('arb', 'rear', '-', 'More rear grip under power.', 'More mid-corner understeer.'),
      o('spring', 'rear', '-', 'More traction.', 'More squat.'),
      beside('diffPlates', null, '+', 'Drives both wheels when one spins.', 'More oversteer on the throttle and more understeer off it.'),
      o('diffPower', null, '+', 'Drives both wheels when one spins.', 'More exit understeer; can snap if both break away.'),
      o('pressure', 'rear', '-', 'Larger contact patch.', 'More heat.'),
    ],
    traction: [
      o('tc', null, '+', 'Cuts power sooner when the rear tyres start to slip.', 'Slower if set too high.'),
      o('arb', 'rear', '-', 'More rear grip as power goes down.', 'More mid-corner understeer.'),
      o('slowBump', 'rear', '-', 'Lets the rear take load as you apply power.', 'Less platform control.'),
      o('spring', 'rear', '-', 'More traction.', 'More squat.'),
    ],
    camberTooMuch: [o('camber', '@', '+', 'Spreads load across the tread.', 'A little less peak cornering grip.')],
    camberTooLittle: [o('camber', '@', '-', 'Uses more of the tyre in corners.', 'Less straight-line braking and traction grip.')],
    pressureHigh: [o('pressure', '@', '-', 'Flattens the contact patch.', 'More rolling drag and heat if taken too far.')],
    pressureLow: [o('pressure', '@', '+', 'Supports the middle of the tread.', 'Less grip if taken too far.')],
    bottoming: [
      o('rideHeight', '@', '+', 'Stops the floor touching down.', 'Less downforce and a higher centre of gravity.'),
      o('packers', '@', '+', 'Limits travel without changing static height.', 'Harsh when the car reaches them.'),
      o('thirdSpring', '@', '+', 'Holds the car up as downforce builds.', 'Less compliance over bumps.'),
      o('spring', '@', '+', 'Holds the car up.', 'Less mechanical grip.'),
    ],
    limiter: [o('finalDrive', null, '+', 'Raises the speed at which top gear runs out.', 'Slightly weaker acceleration.'),
      o('gear', null, '+', 'A longer top gear (or gear stack) raises the speed at which it runs out.', 'Slightly weaker acceleration.')],
    gearLong: [o('finalDrive', null, '-', 'Shorter gearing keeps the engine nearer peak power everywhere and uses the whole rev range by the end of the longest straight.', 'Lower top speed in a tow; more gear changes.'),
      o('gear', null, '-', 'Shorter ratios (or the short gear stack) keep the engine nearer peak power and use the whole rev range by the end of the longest straight.', 'Lower top speed in a tow; more gear changes.')],
    gearBog: [o('gear', null, '-', 'A shorter low gear keeps the revs in the power band out of slow corners.', 'One more gear change on the following straight.'),
      o('finalDrive', null, '-', 'Shortens every gear, so the revs are higher out of slow corners.', 'Top gear runs out sooner: check the fastest point of the lap.')],
    brakeHot: [o('brakeDuct', '@', '-', 'More cooling air to the discs.', 'More drag and cooler tyres.')],
    tyreCold: [o('brakeDuct', '@', '+', 'Hotter brakes pass a little more heat into the wheel and tyre.', 'Brakes run hotter: keep an eye on their temperature.')],
    tyreHot: [o('brakeDuct', '@', '-', 'Cooler brakes pass less heat into the wheel and tyre.', 'A little more drag.')],
  };

  function ruleFor(f) {
    if (f.kind === 'oversteer' && f.phase === 'exit' && f.cause === 'power' && f.band !== 'high') return RULES['oversteer|exit|power'];
    if ((f.kind === 'wheelspin' || f.kind === 'traction') && f.withSlide) return RULES[f.kind].filter((x) => !((x.role === 'diffPower' || x.role === 'diffPlates') && x.dir === '+'));
    if (f.kind === 'understeer' || f.kind === 'oversteer') {
      const speed = f.band === 'high' ? 'fast' : 'slow';
      const offPower = f.kind === 'oversteer' && f.phase === 'mid' && (f.cause === 'braking' || f.cause === 'lift');
      const list = (RULES[f.kind + '|' + (offPower ? 'entry' : f.phase) + '|' + speed] || []).filter((x) => !(offPower && f.cause === 'lift' && x.role === 'brakeBias'));
      if (f.band === 'medium' || f.band === 'all') {
        const aero = (RULES[f.kind + '|' + f.phase + '|fast'] || []).filter((x) => x.role === 'rearWing' || x.role === 'frontAero');
        return list.slice(0, 3).concat(aero.slice(0, 1), list.slice(3));
      }
      return list;
    }
    return RULES[f.kind] || [];
  }

  const SHIFT = {
    'arb|front': [0.6, 1, 0.25], 'arb|rear': [-0.6, -1, -0.8],
    'spring|front': [0.5, 0.8, 0.25], 'spring|rear': [-0.4, -0.8, -0.8],
    'rideHeight|front': [0.3, 0.4, 0.2], 'rideHeight|rear': [-0.3, -0.4, -0.4],
    'rearWing|rear': [0.7, 1, 0.7], 'frontAero|front': [-0.7, -1, -0.6],
    'camber|front': [0.2, 0.5, 0.2], 'camber|rear': [-0.2, -0.5, 0.1],
    'toe|front': [0.4, 0.1, 0], 'toe|rear': [0.4, 0.2, 0.5],
    'slowBump|front': [0.4, 0, 0], 'slowBump|rear': [-0.3, 0, -0.5],
    'slowRebound|front': [0, 0, 0.3], 'slowRebound|rear': [-0.4, 0, 0],
    'brakeBias|': [0.7, 0, 0], 'diffCoast|': [0.7, 0.2, 0], 'diffPreload|': [0.4, 0.2, -0.25], 'diffPlates|': [0.5, 0.2, -0.4],
    'thirdSpring|front': [0.3, 0.4, 0.3], 'thirdSpring|rear': [-0.3, -0.4, -0.3],
    'engineBraking|': [-0.5, 0, 0],
  };
  const PH = ['entry', 'mid', 'exit'], BD = ['low', 'medium', 'high'];
  const PH_WHERE = { entry: 'on corner entry', mid: 'mid-corner', exit: 'on corner exit' };
  const AERO_ROLE = { rearWing: 1, frontAero: 1, thirdSpring: 1 };
  const REACH = { mech: { low: 1, medium: 1, high: 0.4 }, aero: { low: 0, medium: 0.6, high: 1 } };
  const shiftOf = (role, axle, dir) => { const v = SHIFT[role + '|' + (axle || '')]; return v ? v.map((x) => x * (dir === '+' ? 1 : -1)) : null; };

  function stateOf(analysis) {
    const st = {};
    for (const ph of PH) st[ph] = { us: { low: 0, medium: 0, high: 0 }, os: { low: 0, medium: 0, high: 0 }, idx: {}, src: {}, felt: {} };
    st.exit.power = 0;
    const mats = analysis.balance ? [analysis.balance.matrix].concat(analysis.balance.ends || []).filter(Boolean) : [];
    mats.forEach((M, k) => { for (const ph of PH) for (const b of BD) {
      const v = M[ph][b] && M[ph][b].idx;
      if (v == null) continue;
      const us = U.clamp((v - 0.15) / 0.5, 0, 1), os = U.clamp((-v - 0.03) / 0.3, 0, 1);
      const put = () => { st[ph].idx[b] = v; st[ph].src[b] = k; };
      if (us > st[ph].us[b] || (us === 0 && os === 0 && st[ph].idx[b] == null)) { st[ph].us[b] = Math.max(st[ph].us[b], us); if (us > 0 || st[ph].idx[b] == null) put(); }
      if (os > st[ph].os[b]) { st[ph].os[b] = os; if (!(st[ph].us[b] > os)) put(); }
    } });
    for (const f of analysis.findings || []) {
      const k = f.costK != null && f.costK < 1 && !f.felt && !f.agreed ? f.costK : 1;
      const lifted = f.kind === 'oversteer' && f.cause === 'lift' && f.follows;
      const w = (f.raw != null && !lifted ? f.raw : f.severity || 0) * k;
      if ((f.kind === 'wheelspin' && f.axle !== 'front') || f.kind === 'traction' || (f.kind === 'oversteer' && f.cause === 'power' && f.phase !== 'entry')) { st.exit.power = Math.max(st.exit.power, w); continue; }
      if ((f.kind !== 'understeer' && f.kind !== 'oversteer') || !st[f.phase]) continue;
      const side = f.kind === 'understeer' ? 'us' : 'os';
      for (const b of BD) if (f.band === b || f.band === 'all' || !f.band) { st[f.phase][side][b] = Math.max(st[f.phase][side][b], w); if (f.felt || f.agreed) st[f.phase].felt[side] = true; }
    }
    return st;
  }

  const PLACE = 0.9, LEAD_KEEP = 0.3, BROAD_PUSH = 0.15;
  function harmOf(role, axle, dir, f, st, any) {
    const sh = shiftOf(role, axle, dir);
    if (!sh || !st) return null;
    const need = any ? 1e-6 : f ? Math.max(0.1, 0.4 * (f.severity || 0.3)) : 0.15, reach = REACH[AERO_ROLE[role] ? 'aero' : 'mech'];
    let worst = null;
    const own = f ? f.severity || 0.3 : 0, barred = (o) => !any && f && (o.felt || o.size > own);
    const take = (w, o) => { if (w >= need && (!worst || (barred(o) !== barred(worst) ? barred(o) : w > worst.w))) worst = Object.assign({ w }, o); };
    PH.forEach((ph, k) => {
      const s = sh[k];
      if (Math.abs(s) < 0.3) return;
      const side = s > 0 ? 'us' : 'os';
      for (const b of BD) take(st[ph][side][b] * Math.abs(s) * reach[b], { ph, side, size: st[ph][side][b], band: b, idx: st[ph].idx[b], src: st[ph].src[b] || 0, felt: !!st[ph].felt[side] });
      if (ph === 'exit' && s < 0 && st.exit.power && axle !== 'front') take(st.exit.power * Math.abs(s), { ph, side: 'power', size: st.exit.power });
    });
    if (!worst) return null;
    const pct = (v) => (v > 0 ? '+' : '−') + Math.abs(Math.round(v * 100)) + '%';
    worst.text = worst.side === 'power' ? 'would take traction from the rear, which already steps out on the throttle'
      : worst.side === 'us' ? 'would add understeer ' + PH_WHERE[worst.ph] + ', where ' + (worst.felt ? 'you already felt it' : 'the front already pushes' + (worst.idx != null && worst.idx >= 0.15 ? ' (' + pct(worst.idx) + (worst.src === 1 ? ' on the full-tank laps' : worst.src === 2 ? ' on the light-tank laps' : '') + ')' : ''))
        : 'would loosen the rear ' + PH_WHERE[worst.ph] + ', where ' + (worst.felt ? 'you already felt it step out' : 'it already slides');
    return worst;
  }

  function rideHow(setup, axle, delta, gains) {
    if (setup.sim !== 'iracing' || !delta) return null;
    const c = SU().rideControl(setup, axle);
    if (!c) return null;
    const p = c.params[0], gain = gains && gains[axle], g = gain && gain.id === p.id && Math.sign(gain.gain) === c.sign ? gain.gain : null;
    const up = Math.sign(delta) === c.sign, name = p.label.toLowerCase(), unit = p.unit ? ' ' + p.unit : '';
    if (g == null || !/^mm$/i.test(p.unit) || !SU().byRole(setup, 'rideHeight', axle).every((q) => /^mm$/i.test(q.unit))) return 'In the garage: ' + (up ? 'raise' : 'lower') + ' the ' + axle + ' ' + name + ' (now ' + p.raw.trim() + ').';
    const move = Math.round(delta / g * 2) / 2 || Math.sign(delta / g) * 0.5;
    return 'In the garage: ' + axle + ' ' + name + ' ' + p.raw.trim() + ' → about ' + (p.num + move).toFixed(1) + unit + '. In your setups 1 mm there moved the ' + axle + ' ' + Math.abs(g).toFixed(2) + ' mm.';
  }

  const SLOW_SHARE = 0.67, GROUND_FULL = 0.8;
  function aeroHold(role, axle, dir, f, analysis) {
    const all = (analysis && analysis.findings) || [], ride = (analysis && analysis.ride) || null;
    const lowered = role === 'frontAero' && dir === '+' ? 'front' : role === 'rearWing' && dir === '+' ? 'rear' : (role === 'rideHeight' || role === 'thirdSpring') && dir === '-' ? axle : null;
    const touch = lowered ? all.find((x) => x.kind === 'bottoming' && x.axle === lowered) : null;
    if (touch && (role === 'rideHeight' || role === 'thirdSpring' || touch.felt || touch.agreed || sevOf(touch) >= GROUND_FULL)) {
      const share = ride ? ride[lowered + 'LowShare'] : null, seen = share != null ? ' (under 4 mm for ' + (share * 100).toFixed(1) + '% of the lap)' : '';
      const here = 'the ' + lowered + ' is already close to the ground' + seen;
      return role === 'frontAero' ? here + '. More front downforce pushes it lower, where the wing or the floor can stall and the car pushes more. Hold the front up first'
        : role === 'rearWing' ? here + ', and more rear downforce pushes it lower. Hold the rear up first'
          : here + ', and this lowers it further. Hold it up first';
    }
    const wing = (role === 'frontAero' && dir === '+') || (role === 'rearWing' && dir === '-');
    const rake = role === 'rideHeight' && f && f.band === 'high' && ((axle === 'front' && dir === '-') || (axle === 'rear' && dir === '+'));
    if ((wing || rake) && f && f.kind === 'understeer') {
      const slowBand = (x) => x.band === 'low' || x.band === 'all';
      const measured = all.some((x) => x !== f && x.id !== 'exit-lift' && x.kind === 'understeer' && x.phase === f.phase && slowBand(x) && sevOf(x) >= SLOW_SHARE * sevOf(f));
      const said = ((analysis && analysis.felt) || []).some((x) => x.kind === 'understeer' && x.phase === f.phase && slowBand(x));
      if (f.band === 'all' || measured || said) return (said && !measured && f.band !== 'all' ? 'you felt the car push in slow corners too' : 'the car pushes about as much in slow corners')
        + ', where downforce does little, so the cause is mechanical. An aero change is for when the faster corners push more than the slow ones';
    }
    return null;
  }

  function buildChange(role, dir, params, mult) {
    const R = ROLE[role], sign = dir === '+' ? 1 : -1, m = mult || 1;
    const p = params[0], unit = String(p.unit || '').toLowerCase();
    let by = R.by;
    if (m === 1 && params.every((q) => q.flip)) by = 'one step to a ' + (dir === '+' ? (p.flip === 'gap' ? 'smaller gap' : 'lower angle') : (p.flip === 'gap' ? 'bigger gap' : 'higher angle'));
    if (m > 1) by = /^1 step/.test(R.by) ? R.by.replace('1 step', m + ' steps') : /clicks/.test(R.by) ? m * 2 + ' clicks' : R.by.replace(/(\d+(\.\d+)?)/, (x) => String(+(parseFloat(x) * m).toFixed(2)));
    const change = { by, text: titleFor(role, dir, p.axle && !R.fixedAxle && params.every((q) => q.axle === p.axle) ? p.axle : null) + ' by ' + by };
    if (R.units && U.isNum(p.num) && R.units[unit] != null) change.delta = sign * m * R.units[unit];
    else if (R.index && p.index != null && p.max != null) change.steps = sign * m * (R.indexSteps || 1);
    else if (role === 'arb' && params.length === 1 && /^\s*P\d+\s*$/i.test(p.raw)) change.position = sign * m;
    else if (p.order && p.order.indexOf(p.num) >= 0) {
      change.delta = p.order[U.clamp(p.order.indexOf(p.num) + sign * m, 0, p.order.length - 1)] - p.num;
      return change;
    } else if (R.intStep && U.isNum(p.num) && !p.unit && /^\s*-?\d+\s*$/.test(p.raw)) change.delta = sign * m * R.intStep;
    if (change.delta != null) {
      let room = Infinity, bound = null, advised = false;
      for (const q of params) {
        const b = sign > 0 ? q.hi : q.lo;
        if (b == null || !U.isNum(q.num)) continue;
        const r = Math.max(0, sign * (b - q.num));
        if (r < room) { room = r; bound = b; advised = /^advised/.test((sign > 0 ? q.hiSrc : q.loSrc) || ''); }
      }
      if (room < Math.abs(change.delta) - 1e-9) {
        change.delta = sign * room; change.cappedAt = bound;
        change.text = change.text.replace(/ by .*$/, '') + ' to ' + +bound.toFixed(2) + (p.unit ? ' ' + p.unit : '') + (advised ? ', the value iRacing’s setup notes advise for this car' : ', the limit for this car');
      }
    }
    if (role === 'brakeBias' && change.delta == null && U.isNum(p.num) && p.num > 30 && p.num < 80) {
      change.text += ' (to about ' + (p.num + sign * m * 0.5).toFixed(1) + '% front)';
    }
    return change;
  }

  function equivalents(role, axle, dir) {
    const other = axle === 'front' ? 'rear' : axle === 'rear' ? 'front' : null, flip = dir === '+' ? '-' : '+';
    const softer = dir === '-';
    if (role === 'arb' && other) return [
      o('arb', other, flip, 'Shifts roll stiffness between the axles the same way, from the other end of the car.', 'Total roll stiffness goes ' + (softer ? 'up' : 'down') + ', so the car rolls ' + (softer ? 'less' : 'more') + ' overall.'),
      o('spring', axle, dir, (softer ? 'Softer' : 'Stiffer') + ' springs change grip at this end the same way the bar would.', softer ? 'More pitch and a lower ride height at this end under load.' : 'Less compliance over bumps at this end.'),
    ];
    if (role === 'spring' && other) return [
      o('arb', axle, dir, 'Changes roll stiffness at this end without altering ride height.', softer ? 'Slower change of direction.' : 'Less grip at this end in roll.'),
      o('spring', other, flip, 'Shifts the stiffness balance between the axles the same way.', 'Changes ride height and pitch at the other end.'),
    ];
    if (role === 'rearWing') return [o('frontAero', 'front', flip, 'Moves the aero balance the same way from the front of the car.', dir === '+' ? 'Less total downforce.' : FRONT_WING_COST)];
    if (role === 'frontAero') return [o('rearWing', 'rear', flip, 'Moves the aero balance the same way from the rear of the car.', dir === '+' ? 'Less total downforce and less rear stability.' : 'More drag.')];
    if (role === 'rideHeight' && other) return [o('rideHeight', other, flip, 'Changes the rake of the car the same way from the other axle.', 'Moves the whole car ' + (flip === '+' ? 'up, costing some downforce.' : 'down, closer to bottoming.'))];
    return [];
  }

  const blockKey = (role, axle, dir) => role + '|' + (axle || '') + '|' + dir;

  const CONTEST = {
    tradeoff: { label: 'I do not want this trade-off', text: 'trade-off not wanted' },
    none: { label: 'I tried it and it did not help', text: 'tried, did not help' },
    worse: { label: 'I tried it and it made the car worse', text: 'tried, made it worse' },
  };
  const contestText = (e) => (CONTEST[e && e.reason] || CONTEST.tradeoff).text;

  function resolve(setup, role, axle, dir, guard) {
    const blocked = guard instanceof Set ? guard : guard && guard.blocked, limits = guard instanceof Set ? null : guard && guard.limits;
    const contested = guard instanceof Set ? null : guard && guard.contested;
    let params = SU().byRole(setup, role, axle || undefined);
    if (role === 'brakeBias') params = params.filter((p) => !/fine|peak|migration/.test(p.id)).slice(0, 1);
    if (role === 'tc' || role === 'abs') params = params.filter((p) => U.isNum(p.num)).slice(0, 1);
    const label = labelFor(role, axle);
    if (!params.length) return { params, why: label + ' (not adjustable on this car)' };
    const was = role === 'diffPlates' && !SU().byRole(setup, 'diffPower').length ? blockKey('diffPower', axle, dir) : null;
    if (blocked && was && blocked.has(was)) return { params: [], why: titleFor(role, dir, axle) + ' (you marked this as not possible)' };
    if (contested && was && contested.has(was)) return { params: [], contested: true, why: titleFor(role, dir, axle) + ' (' + contestText(contested.get(was)) + ')' };
    if (role === 'arb' && dir === '-') { const off = params.find((p) => p.index == null && /^\s*disconnected/i.test(p.raw)); if (off) return { params: [], why: label + ' (already disconnected)' }; }
    if (blocked && blocked.has(blockKey(role, axle, dir))) return { params: [], why: titleFor(role, dir, axle) + ' (you marked this as not possible)' };
    if (contested && contested.has(blockKey(role, axle, dir))) return { params: [], contested: true, why: titleFor(role, dir, axle) + ' (' + contestText(contested.get(blockKey(role, axle, dir))) + ')' };
    if ((role === 'gear' || role === 'finalDrive') && gearEnd(params, dir)) return { params: [], why: label + ' (already the ' + (dir === '-' ? 'shortest' : 'longest') + ': ' + params[0].raw + ')' };
    const floor = role === 'pressure' && dir === '-' && guard && !(guard instanceof Set) && guard.pressureFloor;
    const stuck = params.map((p) => SU().limitReason(p, dir, limits) || (floor && floor[p.axle] && floor[p.axle].unit === p.unit && U.isNum(p.num) && p.num <= floor[p.axle].num + 0.05
      ? p.raw.trim() + ' is the lowest you have run on this car, in ' + floor[p.axle].n + ' setups, and may be the garage minimum' : null));
    if (stuck.every(Boolean)) return { params: [], why: label + ' (' + stuck[0] + ')' };
    if (role === 'arb' && params.length > 1) {
      const fine = params.filter((p, i) => !stuck[i] && /^\s*P\d+\s*$/i.test(p.raw));
      if (fine.length === 1) return { params: fine, why: null };
    }
    return { params: params.filter((p, i) => !stuck[i]), why: null };
  }

  function fixViolations(setup, suggestions, byKey) {
    if (!STA.carLimits) return [];
    const list = STA.carLimits.violations(setup), groups = new Map();
    for (const v of list) {
      if (!v.p.role || !ROLE[v.p.role]) continue;
      const key = v.p.role + '|' + (v.p.axle || '');
      const g = groups.get(key) || { key, role: v.p.role, axle: v.p.axle || null, side: v.side, bound: v.bound, src: v.src, params: [] };
      g.params.push(v.p); groups.set(key, g);
    }
    for (const g of groups.values()) {
      const dir = g.side === 'above' ? '-' : '+', unit = g.params[0].unit ? ' ' + g.params[0].unit : '', to = +g.bound.toFixed(2) + unit;
      const title = titleFor(g.role, dir, g.axle) + ' to ' + to;
      const s = {
        key: g.key, blockKey: blockKey(g.role, g.axle, dir), role: g.role, axle: g.axle, dir, title, amount: '', fix: true,
        paramIds: g.params.map((p) => p.id), current: SU().describe(g.params), change: { text: title, to: g.bound },
        effect: 'Limit: ' + (g.side === 'above' ? 'max ' : 'min ') + to + ' (' + g.src.replace(/^from the /, '') + '). Do this first; the car can fail tech inspection as it is.',
        cost: '', reasons: [labelFor(g.role, g.axle) + ' ' + g.side + ' the limit'], findingIds: [],
        confidence: /manual/.test(g.src) ? 'high' : 'medium', primary: true, insteadOf: null, score: 100,
      };
      byKey.set(g.key, s); suggestions.push(s);
    }
    return list;
  }

  function againstStreak(trail, key, dir) {
    const e = trail && trail.get(key);
    if (!e || e.dir === dir || !e.lap || (e.own && e.own.slower) || e.made > STA.learning.FEW_CHANGES) return null;
    const moved = 'you moved this the other way (' + e.from + ' → ' + e.to + (e.n > 1 ? ', ' + e.n + ' steps' : '') + ')';
    const by = e.lap.secs < 0 ? Math.abs(e.lap.secs).toFixed(2) + ' s on a typical lap' : null;
    if (e.lap.faster) return { inside: false, text: moved + ' and your laps are quicker than before you did' + (by ? ', by ' + by : ' once the fuel is allowed for') };
    if (e.lap.inside) return { inside: true, text: moved + ' and your typical lap since is ' + (by ? by.replace(' on a typical lap', '') + ' quicker' : 'no slower') + ', which is inside the scatter of these runs' };
    return null;
  }
  const LAP_HOLD = 2, LAP_LEAN = 1;
  const TRACK_BOUND = { gear: 1, finalDrive: 1, rearWing: 1, frontAero: 1, rearAeroPart: 1, frontAeroPart: 1, aeroTrim: 1 };
  const evAt = (e, track) => (!e ? null : TRACK_BOUND[e.role] ? (e.tracks && e.tracks[U.slug(track || '')]) || null : e);
  const TIE = 0.1;
  const pastOf = (s) => Math.sign((s.record || 0) + (s.lapProven ? 1 : 0) - (s.lapAgainst ? 1 : 0) + (s.learned ? 1 : 0) + (s.undo ? 1 : 0));
  function breakTies(list, tier) {
    for (let i = 0; i < list.length;) {
      let j = i + 1;
      while (j < list.length && tier(list[j]) === tier(list[i]) && list[i].score - list[j].score <= TIE) j++;
      const group = list.slice(i, j).sort((a, b) => pastOf(b) - pastOf(a) || b.score - a.score);
      group.forEach((s, k) => { if (s !== list[i + k] && pastOf(s)) s.byPast = true; });
      for (let k = 0; k < group.length; k++) list[i + k] = group[k];
      i = j;
    }
    return list;
  }
  const lead = (e) => (e ? e.faster - e.slower : 0);
  const lastWord = (e) => (e && e.trials && e.trials.length ? e.trials[e.trials.length - 1].word : null);
  const paid = (e) => (e && e.net < 0 && lastWord(e) !== 'slower' ? Math.max(0, lead(e)) : 0);
  const lost = (e) => (e && e.net > 0 && lastWord(e) !== 'faster' ? Math.max(0, -lead(e)) : 0);
  const perLap = (e) => { const w = e.faster + e.slower; return w > 0 ? Math.abs(e.net) / w : 0; };
  const evText = (e) => (perLap(e) >= 0.03 ? ' (about ' + perLap(e).toFixed(2) + ' s a lap, ' : ' (') + (e.n === 1 ? '1 run' : e.n + ' runs')
    + ((e.trials || []).some((t) => t.shared) ? ', made with other changes' : '') + ')';
  function lapSays(ev, role, axle, dir, track) {
    if (!ev) return null;
    const own = evAt(ev.get(blockKey(role, axle, dir)), track), opp = evAt(ev.get(blockKey(role, axle, dir === '+' ? '-' : '+')), track);
    const here = TRACK_BOUND[role] ? ' at this track' : '';
    if (paid(opp) >= LAP_LEAN && paid(own) < LAP_LEAN) return { against: true, text: 'the opposite change (' + opp.title.toLowerCase() + ') was followed by faster laps on this car' + here + evText(opp) };
    if (lost(own) >= LAP_LEAN && lost(opp) < LAP_LEAN) return { against: true, text: 'was followed by slower laps on this car' + here + evText(own) };
    if (paid(own) >= LAP_LEAN && paid(opp) < LAP_LEAN) return { proven: 'Followed by faster laps on this car' + here + evText(own) + '.', own, strong: paid(own) >= LAP_HOLD };
    return null;
  }
  const gearEnd = (params, dir) => params.length > 0 && params.every((p) => { const v = String(p.raw).toLowerCase(); return dir === '-' ? /\bshort/.test(v) : /\b(tall|long)/.test(v); });

  function applyHistory(s, outcomes) {
    const all = outcomes && outcomes.get(s.blockKey);
    const st = all && all.by && s.targetKey && all.by[s.targetKey] ? all.by[s.targetKey] : all;
    if (!st || !st.tried) return;
    s.history = st;
    const avg = st.timed ? st.time / st.timed : null;
    s.record = Math.sign(st.helped - st.hurt - (st.dead != null ? st.dead : st.none));
    const n = (k, word) => (k ? k + ' ' + word : null);
    s.historyText = 'On this car before: ' + [n(st.helped, 'helped'), n(st.none, 'no effect'), n(st.hurt, 'worse')].filter(Boolean).join(', ') + '.'
      + (avg != null && Math.abs(avg) >= 0.03 ? ' About ' + Math.abs(avg).toFixed(2) + ' s a lap ' + (avg < 0 ? 'faster' : 'slower') + '.' : '');
  }

  function paceFinding(analysis, setup, outcomes, pace) {
    if (!pace || !pace.track) return null;
    const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : null; };
    const trials = [];
    for (const dir of ['-', '+']) {
      const st = outcomes && outcomes.get(blockKey('rearWing', 'rear', dir));
      for (const t of (st && st.trials) || []) {
        if (t.net == null || !STA.library || !STA.library.sameTrack(t.track, pace.track)) continue;
        if (t.cause !== 'paceGain' && t.cause !== 'paceLoss' && t.cause !== 'paceEven') continue;
        trials.push(Object.assign({ dir, a: num(t.from), b: num(t.to) }, t));
      }
    }
    trials.sort((x, y) => x.when - y.when);
    const COST = { '-': 'Less grip in fast corners and under braking.', '+': 'More drag: lower top speed.' };
    const base = { id: 'pace-wing', kind: 'pace', title: 'Lap time', severity: 0.45 };
    const secs = (v) => Math.abs(v).toFixed(2) + ' s a lap';
    if (!trials.length) {
      const unstable = analysis.findings.some((f) => (f.kind === 'oversteer' && f.band === 'high') || f.kind === 'rearLock');
      if (!pace.shares || pace.shares.S < 0.5 || unstable) return null;
      return Object.assign(base, { severity: 0.25, confidence: 'low',
        option: o('rearWing', 'rear', '-', 'An experiment: ' + Math.round(pace.shares.S * 100) + '% of this lap is on the straights. Judge it on lap time in the next run, not on feel.', COST['-']) });
    }
    const level = new Map(), shaky = new Set();
    for (const t of trials) {
      if (t.a == null || t.b == null) continue;
      if (level.has(t.a)) level.set(t.b, level.get(t.a) + t.net);
      else if (level.has(t.b)) level.set(t.a, level.get(t.b) - t.net);
      else { level.clear(); shaky.clear(); level.set(t.a, 0); level.set(t.b, t.net); }
      if (t.shared) { shaky.add(t.a); shaky.add(t.b); }
    }
    const wp = SU().byRole(setup, 'rearWing', 'rear')[0] || SU().byRole(setup, 'rearWing')[0];
    const now = wp ? (U.isNum(wp.num) ? wp.num : num(wp.raw)) : null;
    if (now == null || !level.has(now)) return null;
    const SIG = 0.05, at = level.get(now);
    let best = now;
    for (const [lv, t] of level) if (t < level.get(best)) best = lv;
    const conf = (lv, gap) => (shaky.has(lv) || shaky.has(now) || gap < 3 * SIG ? 'low' : 'medium');
    if (at - level.get(best) >= SIG) {
      const dir = best < now ? '-' : '+';
      return Object.assign(base, { confidence: conf(best, at - level.get(best)),
        option: o('rearWing', 'rear', dir, 'Wing ' + best + ' was ' + secs(at - level.get(best)) + ' faster than ' + now + ' here. This goes back toward it.', COST[dir]) });
    }
    const lower = Array.from(level.keys()).filter((lv) => lv < now), higher = Array.from(level.keys()).filter((lv) => lv > now);
    const nearest = (list, pick) => (list.length ? pick.apply(null, list) : null);
    const hi = nearest(higher, Math.min), lo = nearest(lower, Math.max);
    const up = hi == null ? null : level.get(hi) - at, down = lo == null ? null : level.get(lo) - at;
    const on = (other, gap) => 'Wing ' + now + ' is ' + secs(gap) + ' faster than ' + other + ' here. One more step the same way may gain again; judge it on lap time.';
    if (up != null && down == null && up >= SIG) {
      return Object.assign(base, { confidence: conf(hi, up),
        option: o('rearWing', 'rear', '-', on(hi, up), COST['-']) });
    }
    if (down != null && up == null && down >= SIG) {
      return Object.assign(base, { confidence: conf(lo, down),
        option: o('rearWing', 'rear', '+', on(lo, down), COST['+']) });
    }
    return null;
  }

  const flip = (dir) => (dir === '+' ? '-' : '+');
  const sevOf = (f) => (f.raw != null ? f.raw : f.severity || 0);
  const runsText = (n) => (n === 1 ? '1 change' : n + ' changes in a row');

  function repeatOf(trail, key, dir, f) {
    const e = trail && trail.get(key);
    if (!e || e.dir !== dir || e.n < 2 || !e.then) return null;
    const was = (e.then.findings || e.then.tendencies || []).find((x) => x.id === f.id);
    if (!was || !U.isNum(was.severity)) return null;
    if (sevOf(f) <= 0.67 * sevOf(was)) return null;
    return 'already made ' + e.n + ' times in a row (' + e.from + ' → ' + e.to + ') and this has not shrunk: another step will not fix it';
  }

  function stepsSpent(f, findings, trail) {
    if (!trail || !trail.size) return 0;
    const mates = f.group ? findings.filter((x) => x.group === f.group) : [f];
    let steps = 0;
    for (const e of trail.values()) {
      const then = e.then ? e.then.findings || e.then.tendencies || [] : [];
      if (mates.some((m) => {
        const was = then.find((x) => x.id === m.id);
        return was && sevOf(m) > 0.67 * sevOf(was) && ruleFor(m).some((o) => o.role === e.role && ((o.axle === '@' ? m.axle : o.axle) || null) === (e.axle || null) && o.dir === e.dir);
      })) steps += e.n;
    }
    return steps;
  }

  function grownSince(f, then, analysis) {
    if (!then || !(then.findings || then.tendencies) || (STA.learning && then.v != null && then.v !== STA.learning.SNAPSHOT_V)) return null;
    const pct = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v * 100)) + '%';
    if (f.kind === 'understeer') {
      const band = f.band && f.band !== 'all' ? f.band : 'all';
      const now = analysis.balance && analysis.balance.matrix[f.phase] && analysis.balance.matrix[f.phase][band] ? analysis.balance.matrix[f.phase][band].idx : null;
      const was = then.balance && then.balance[f.phase] ? then.balance[f.phase][band] : null;
      return now != null && was != null && now - was >= 0.08 ? { by: now - was, text: 'gone from ' + pct(was) + ' to ' + pct(now) } : null;
    }
    const was = (then.findings || then.tendencies || []).find((x) => x.id === f.id);
    if (!was) return f.measured || !f.felt ? { by: sevOf(f), text: 'appeared' } : null;
    return sevOf(f) - sevOf(was) >= 0.15 ? { by: sevOf(f) - sevOf(was), text: 'got worse' } : null;
  }

  function undoFor(f, trail, analysis) {
    if (!trail || !trail.size || (f.kind !== 'understeer' && f.kind !== 'oversteer') || f.cause === 'power') return [];
    const k = PH.indexOf(f.phase), want = f.kind === 'understeer' ? 1 : -1, out = [];
    for (const e of trail.values()) {
      const sh = shiftOf(e.role, e.axle, e.dir);
      if (!sh || sh[k] * want < 0.3) continue;
      const g = grownSince(f, e.then, analysis);
      if (!g) continue;
      out.push({ role: e.role, axle: e.axle || null, dir: flip(e.dir), weight: sh[k] * want,
        effect: 'Takes back part of an earlier change. ' + labelFor(e.role, e.axle) + ' went from ' + e.from + ' to ' + e.to + ' (' + runsText(e.n) + '), and since then ' + lowerFirst(f.title) + ' has ' + g.text + '.',
        cost: 'Gives back some of what that change was made for.' });
    }
    return out.sort((a, b) => b.weight - a.weight).slice(0, 2);
  }

  const DRIVE = {
    power: ['Squeeze the throttle on as you take the steering off: the more lock is still on, the less throttle the rear can take.', 'Short-shift out of the slowest corners.'],
    braking: ['Finish the heavy braking in a straight line and come off the pedal smoothly as you turn in.', 'Downshift a little later, so engine braking is not added to the turn-in.'],
    lift: ['Ease off the throttle instead of lifting suddenly, or keep a little on to hold the rear.'],
  };

  function advise(analysis, setup, opts) {
    const suggestions = [], skipped = [], exhausted = [], held = [], byKey = new Map(), aeroKept = new Map();
    const driving = [];
    for (const f of analysis.findings || []) {
      if (f.kind !== 'oversteer' || !DRIVE[f.cause] || driving.some((d) => d.cause === f.cause)) continue;
      driving.push({ finding: f.title, cause: f.cause, phase: f.phase, text: f.causeText || '', tips: DRIVE[f.cause] });
    }
    const blocked = { blocked: (opts && opts.blocked) || null, limits: (opts && opts.limits) || null, contested: (opts && opts.contested) || null, pressureFloor: (opts && opts.pressureFloor) || null };
    if (!setup) return { suggestions, skipped, exhausted, held, driving, violations: [], car: null, note: 'This file has no setup stored in it, so advice is given as findings only. Load the setup to get specific changes.' };
    const car = STA.carLimits ? STA.carLimits.apply(setup, opts && opts.track, blocked.limits) : null;
    const violations = fixViolations(setup, suggestions, byKey);

    const outs = (opts && opts.outcomes) || null, learned = (opts && opts.learned) || null;
    const st = stateOf(analysis), trail = (opts && opts.trail) || null, lapEv = (opts && opts.lapEvidence) || null;
    const wing = paceFinding(analysis, setup, outs, opts && opts.pace);
    const weigh = (f) => (STA.cost ? STA.cost.weightOf(f) : f.severity);
    for (const f of analysis.findings.concat(wing ? [wing] : [])) {
      const tk = STA.learning ? STA.learning.targetKey(f) : null;
      const own = (learned && tk && learned.get(tk)) || [];
      const same = (a, b) => a.role === b.role && ((a.axle === '@' ? f.axle : a.axle) || null) === ((b.axle === '@' ? f.axle : b.axle) || null) && a.dir === b.dir;
      const usual = ruleFor(f);
      let list = f.option ? [Object.assign({ lone: true }, f.option)] : usual.map((x) => { const e = own.find((y) => same(x, y)); return e ? Object.assign({}, x, { learned: e.n }) : x; });
      if (f.rearFirst) list = list.filter((x) => FRONT_ONLY[x.role] && (x.axle === 'front' || (x.axle === '@' && f.axle === 'front') || x.role === 'frontAero')).map((x) => Object.assign({ lone: true }, x));
      const frontAxle = (x) => x.axle === 'front' || (x.axle === '@' && f.axle === 'front');
      if (f.first) list = list.filter(frontAxle);
      if (!f.option) {
        const back = undoFor(f, trail, analysis).filter((x) => !f.keepRear || frontAxle(x));
        list = list.map((x) => { const e = back.find((y) => same(x, y)); return e ? Object.assign({}, x, { takesBack: true, effect: e.effect, cost: e.cost }) : x; });
      }
      let taken = 0;
      const unavailable = [], contestedHere = [], heldHere = [];
      const tradable = f.kind === 'understeer' || f.kind === 'oversteer' || f.kind === 'wheelspin' || f.kind === 'traction';
      const keepOf = (role, axle, dir) => { const h = tradable && !f.option ? harmOf(role, axle, dir, f, st, true) : null; return h ? Math.max(0, 1 - h.w / (f.severity || 0.3)) : 1; };
      let place = -1;
      list = list.map((x, i) => { if (!x.beside || place < 0) place++; return { x, i, place }; }).map(({ x, i, place: at }) => ({ x, i, v: Math.pow(PLACE, at) * keepOf(x.role, (x.axle === '@' ? f.axle : x.axle) || null, x.dir) }))
        .sort((a, b) => b.v - a.v || a.i - b.i).map((o) => o.x);
      const tooCostly = (role, axle, dir) => {
        if (!tradable || f.option) return null;
        const own = f.severity || 0.3, h = harmOf(role, axle, dir, f, st), all = harmOf(role, axle, dir, f, st, true);
        if (h && h.felt) return h.text;
        if (h && h.size > own) return h.text + ', and that is the bigger problem';
        return all && all.w >= own ? all.text + ', by at least as much as it cures here' : null;
      };
      for (const x of list) {
        const axle = (x.axle === '@' ? f.axle : x.axle) || null, why = tooCostly(x.role, axle, x.dir), title = why && titleFor(x.role, x.dir, axle);
        if (why && resolve(setup, x.role, axle, x.dir, blocked).params.length && !heldHere.some((h) => h.title === title)) heldHere.push({ title, why, repeat: false });
      }
      const feet = (f.kind === 'oversteer' && DRIVE[f.cause]) || f.group === 'power';
      const spent = feet && !f.option ? stepsSpent(f, analysis.findings, trail) : 0;
      if (spent >= 3) {
        exhausted.push({ finding: f.title, contested: [], held: true, spent, why: spent + ' changes have been made for this over the last runs and it has not shrunk, so the car is not what causes it.',
          tips: (DRIVE[f.cause] || DRIVE.power).concat(STA.technique ? STA.technique.forFinding(f) : []).slice(0, 2) });
        continue;
      }
      const standIn = (s) => { if (contestedHere.length) s.alternativeTo = Array.from(new Set((s.alternativeTo || []).concat(contestedHere))); };
      for (const first of list) {
        if (taken >= 2) break;
        const axle0 = first.axle === '@' ? f.axle : first.axle;
        const tries = [Object.assign({}, first, { axle: axle0 })].concat(first.lone || f.kind === 'bottoming' ? [] : equivalents(first.role, axle0, first.dir).filter((x) => !f.first || frontAxle(x)));
        let failedWhy = null;
        for (const opt of tries) {
          const axle = opt.axle || null;
          const r = resolve(setup, opt.role, axle, opt.dir, blocked);
          if (!r.params.length) { unavailable.push(r.why); if (r.contested) contestedHere.push(r.why); if (!failedWhy) failedWhy = r.why; continue; }
          const key = opt.role + '|' + (axle || '');
          const twin = opt.role === 'arb' ? 'spring' : opt.role === 'spring' ? 'arb' : null;
          const onPower = twin && !f.option && (f.kind === 'wheelspin' || f.kind === 'traction' || f.cause === 'power');
          const broad = onPower && opt.dir === (axle === 'rear' ? '-' : '+') && ['entry', 'mid'].some((ph) => BD.some((b) => st[ph].us[b] >= BROAD_PUSH));
          if (broad) {
            const title = titleFor(opt.role, opt.dir, axle), why = tooCostly(opt.role, axle, opt.dir) || 'acts through the whole corner, where the car already pushes, and this is only on the way out';
            if (!heldHere.some((h) => h.title === title)) heldHere.push({ title, why, repeat: false });
            if (!failedWhy) failedWhy = title + ' (' + why + ')';
            continue;
          }
          if (onPower && suggestions.some((x) => x.role === twin && (x.axle || null) === axle && x.dir === opt.dir && !x.fix && x.findingIds.indexOf(f.id) >= 0)) continue;
          const says = f.option ? null : lapSays(lapEv, opt.role, axle, opt.dir, opts && opts.track);
          const streak = f.option ? null : againstStreak(trail, key, opt.dir);
          const kept = aeroKept.get(key);
          const aeroWhy = kept && kept.dir !== opt.dir && kept.id !== f.id && opt.role !== 'rideHeight' ? 'this is the opposite of the usual answer to ' + lowerFirst(kept.finding) + ', which is only held back for now'
            : f.option ? null : aeroHold(opt.role, axle, opt.dir, f, analysis);
          if (aeroWhy) {
            const title = titleFor(opt.role, opt.dir, axle);
            if (!heldHere.some((h) => h.title === title)) heldHere.push({ title, why: aeroWhy, aero: true });
            if (!failedWhy) failedWhy = title + ' (' + aeroWhy + ')';
            if (!kept) aeroKept.set(key, { dir: opt.dir, finding: f.title, id: f.id });
            continue;
          }
          const keep = keepOf(opt.role, axle, opt.dir);
          const hm = f.option ? null : harmOf(opt.role, axle, opt.dir, tradable ? f : null, st), costly = tooCostly(opt.role, axle, opt.dir);
          if ((tradable || f.kind === 'bottoming') && !f.option) {
            const why = costly || repeatOf(trail, key, opt.dir, f);
            if (why) {
              const title = titleFor(opt.role, opt.dir, axle);
              if (!heldHere.some((h) => h.title === title)) heldHere.push({ title, why, repeat: !costly });
              if (!failedWhy) failedWhy = title + ' (' + why + ')';
              continue;
            }
          }
          const existing = byKey.get(key);
          if (existing) {
            if (existing.dir === opt.dir && existing.fix) { existing.reasons.push(f.title); existing.findingIds.push(f.id); continue; }
            if (existing.dir === opt.dir && !existing.fix && existing.findingIds.indexOf(f.id) >= 0) break;
            if (existing.dir === opt.dir) {
              const sameProblem = f.group && existing.groups.indexOf(f.group) >= 0;
              existing.reasons.push(f.title); existing.findingIds.push(f.id); if (!sameProblem) existing.score += weigh(f) * 0.5;
              if (f.group && !sameProblem) existing.groups.push(f.group);
              if (says && says.against && !existing.lapAgainst) existing.lapAgainst = says.text;
              standIn(existing); taken++; break;
            }
            if (existing.fix) continue;
            existing.conflict = (existing.conflict || []).concat(f.title);
            if (f.felt || f.agreed) existing.againstFelt = true;
            continue;
          }
          const change = buildChange(opt.role, opt.dir, r.params, 1);
          const s = {
            key, blockKey: blockKey(opt.role, axle, opt.dir), role: opt.role, axle, dir: opt.dir, title: change.cappedAt != null ? change.text : titleFor(opt.role, opt.dir, axle),
            amount: change.cappedAt != null ? '' : change.by, targetKey: tk, learned: opt.learned || 0, paramIds: r.params.map((p) => p.id), current: SU().describe(r.params), change,
            effect: opt.effect, cost: opt.cost, reasons: [f.title], findingIds: [f.id], groups: f.group ? [f.group] : [], primary: taken === 0 && f.id !== 'pace-wing' && keep >= LEAD_KEEP,
            confidence: feet && f.confidence === 'high' ? 'medium' : f.confidence, undo: !!opt.takesBack, sideEffect: hm ? hm.text : null,
            insteadOf: opt === tries[0] ? null : failedWhy, score: weigh(f) * (taken === 0 ? 1 : 0.6) * keep,
          };
          if (opt.role === 'brakeBias' && analysis.wheels) {
            const share = opt.dir === '+' ? analysis.wheels.frontInside : analysis.wheels.rearInside;
            if (share >= 0.05) s.sideEffect = (s.sideEffect ? s.sideEffect + '; ' : '') + 'the inside ' + (opt.dir === '+' ? 'front' : 'rear') + ' wheel already slows or stops for ' + Math.round(share * 100) + '% of hard braking while turning in, and this puts more braking on it';
          }
          if (opt.role === 'rideHeight') s.how = rideHow(setup, axle, change.delta, opts && opts.rideGain);
          if (says && says.proven && !streak) s.lapProven = says.proven;
          if (says && says.against) s.lapAgainst = says.text;
          else if (streak) { s.lapAgainst = streak.text; s.lapInside = streak.inside; }
          standIn(s);
          byKey.set(key, s); suggestions.push(s); taken++;
          break;
        }
      }
      if (unavailable.length) skipped.push({ finding: f.title, items: Array.from(new Set(unavailable)) });
      if (heldHere.length) held.push({ finding: f.title, items: heldHere });
      if (!taken && (contestedHere.length || heldHere.length) && !heldHere.some((h) => h.aero)) exhausted.push({ finding: f.title, contested: Array.from(new Set(contestedHere)), held: heldHere.length > 0,
        tips: (DRIVE[f.cause] && f.kind === 'oversteer' ? DRIVE[f.cause] : []).concat(STA.technique ? STA.technique.forFinding(f) : []).slice(0, 3) });
    }
    for (const s of suggestions) if (!s.fix && !(s.findingIds.length === 1 && s.findingIds[0] === 'pace-wing')) applyHistory(s, opts && opts.outcomes);
    const mine = addIdeas(opts && opts.ideas, analysis.findings, setup, blocked, outs, learned, suggestions, byKey);
    const waits = new Set(analysis.findings.filter((f) => f.rearFirst).map((f) => f.id));
    for (const s of suggestions) if (!s.fix && s.findingIds.length && s.findingIds.every((id) => waits.has(id))) s.rearFirst = true;
    for (const s of suggestions) if (s.againstFelt && !s.yours && !s.fix) { s.primary = false; s.score *= 0.5; }
    const doubted = new Set(analysis.findings.filter((f) => f.cost && f.cost.verdict === 'quicker' && !f.felt && !f.agreed).map((f) => f.id));
    for (const s of suggestions) if (!s.fix && !s.yours && s.findingIds.length && s.findingIds.every((id) => doubted.has(id))) { s.doubt = true; s.primary = false; }
    const tier = (s) => (s.fix ? 3 : s.doubt ? 0.25 : s.rearFirst ? 0.5 : s.primary ? 2 : 1);
    suggestions.sort((a, b) => tier(b) - tier(a) || b.score - a.score);
    breakTies(suggestions, tier);
    suggestions.forEach((s, i) => { s.rank = i + 1; });
    const whenOf = new Map((analysis.findings || []).map((f) => [f.id, f.when || 'both']));
    for (const s of suggestions) {
      const w = new Set(s.findingIds.map((id) => { const x = whenOf.get(id); return x === 'start' || x === 'end' ? x : 'both'; }));
      s.when = w.size === 1 ? Array.from(w)[0] : 'both';
    }
    const offered = new Set(suggestions.map((s) => s.blockKey + '|' + s.title).concat(suggestions.map((s) => titleFor(s.role, s.dir, s.axle))));
    for (const h of held) h.items = h.items.filter((i) => !offered.has(i.title));
    return { suggestions, skipped, exhausted, held: held.filter((h) => h.items.length), driving, violations, car, note: '', ideas: mine.judged, heldBack: mine.heldBack };
  }

  const lowerFirst = (t) => String(t || '').replace(/^./, (c) => c.toLowerCase());

  function judgeIdea(idea, findings, setup, guard, outcomes, learned) {
    if (!idea || !ROLE[idea.role] || (idea.dir !== '+' && idea.dir !== '-')) return null;
    const axle = idea.axle || null, dir = idea.dir, key = blockKey(idea.role, axle, dir);
    const r = resolve(setup, idea.role, axle, dir, { blocked: guard && guard.blocked, limits: guard && guard.limits });
    const out = { idea, key, role: idea.role, axle, dir, title: titleFor(idea.role, dir, axle), aim: null, helps: [], hurts: [], reasons: [], verdict: 'try', params: r.params };
    if (!r.params.length) { out.verdict = 'impossible'; out.reasons.push(r.why); return out; }
    const opp = dir === '+' ? '-' : '+', change = { role: idea.role, axle, dir, key }, back = { role: idea.role, axle, dir: opp, key: blockKey(idea.role, axle, opp) };
    const tk = (f) => STA.learning.targetKey(f);
    const learnedFor = (c, f) => ((learned && learned.get(tk(f))) || []).some((e) => e.key === c.key);
    const answers = (c, f) => STA.learning.addresses(c, f) || learnedFor(c, f);
    out.helps = findings.filter((f) => answers(change, f));
    out.hurts = findings.filter((f) => !answers(change, f) && answers(back, f));
    out.aim = idea.for === 'pace' ? 'pace' : STA.feel ? STA.feel.aimOf(idea, findings) : null;
    const target = out.aim && out.aim !== 'pace' ? out.aim : null, main = target ? [target] : out.helps;
    const rec = (f) => { const st = outcomes && outcomes.get(key); return st && st.by ? st.by[tk(f)] : null; };
    const say = (v, text) => { out.verdict = v; out.reasons.unshift(text); return out; };

    for (const f of main) {
      const b = rec(f);
      if (b && b.tried && !b.helped && b.hurt) out.reasons.push('Made ' + lowerFirst(f.title) + ' worse on this car before (' + b.hurt + ' of ' + b.tried + (b.tried === 1 ? ' run' : ' runs') + ').');
      if (b && b.helped) out.reasons.push('Helped with ' + lowerFirst(f.title) + ' on this car before (' + b.helped + ' of ' + b.tried + ').');
      if (b && b.tried && !b.helped && !b.hurt && b.dead >= 2) out.reasons.push('Had no effect on ' + lowerFirst(f.title) + ' here twice.');
    }
    if (target && out.hurts.indexOf(target) >= 0) return say('against', 'Usually makes ' + lowerFirst(target.title) + ' worse: the usual answer is the opposite.');
    const weight = (f) => f.severity * (f.felt || f.agreed ? 1.25 : 1);
    const worst = out.hurts.slice().sort((a, b) => weight(b) - weight(a))[0];
    const best = main.filter((f) => out.helps.indexOf(f) >= 0).sort((a, b) => weight(b) - weight(a))[0];
    if (worst && (!best || weight(worst) > weight(best) * 1.1)) return say('against', 'Makes ' + lowerFirst(worst.title) + ' worse' + (best ? ', which matters more here than ' + lowerFirst(best.title) : '') + '.');
    if (worst) out.reasons.push('Also makes ' + lowerFirst(worst.title) + ' worse.');
    const aeroWhy = [null].concat(main).map((f) => aeroHold(idea.role, axle, dir, f, { findings })).find(Boolean);
    if (aeroWhy) return say('try', aeroWhy.charAt(0).toUpperCase() + aeroWhy.slice(1) + '.');
    if (out.aim === 'pace') return say('try', 'For lap time: judged on where the lap gains or loses after your next run.');
    if (target && out.helps.indexOf(target) < 0) return say('try', 'Not one of the app\'s usual answers for ' + lowerFirst(target.title) + '. Worth one run: the app will judge it against that.');
    if (!main.length) return say('try', 'Answers none of the problems on the car now. Judged on lap time after your next run.');
    if (worst || out.reasons.some((t) => /^(Had no effect|Made )/.test(t))) return say('try', 'Answers ' + main.map((f) => lowerFirst(f.title)).join('; ') + '.');
    return say('good', 'Answers ' + main.map((f) => lowerFirst(f.title)).join('; ') + '.');
  }

  function addIdeas(ideas, findings, setup, guard, outcomes, learned, suggestions, byKey) {
    const judged = [], heldBack = [];
    for (const idea of ideas || []) {
      const j = judgeIdea(idea, findings, setup, guard, outcomes, learned);
      if (!j) continue;
      judged.push(j);
      const f0 = j.aim && j.aim !== 'pace' ? j.aim : j.helps[0] || null;
      const appFor = (f) => suggestions.find((s) => !s.fix && !s.yours && f && s.findingIds.indexOf(f.id) >= 0 && s.blockKey !== j.key);
      if (j.verdict === 'against' || j.verdict === 'impossible') {
        const alt = appFor(f0); if (alt) j.instead = alt.title;
        const also = suggestions.find((s) => s.blockKey === j.key && !s.fix); if (also) j.alsoApp = also;
        heldBack.push(j); continue;
      }
      let same = suggestions.find((s) => s.role === j.role && (s.axle || null) === j.axle && !s.fix);
      if (same && same.dir !== j.dir && same.againstFelt) {
        suggestions.splice(suggestions.indexOf(same), 1); byKey.delete(same.key);
        j.replaced = same; j.reasons.push('Replaces the app\'s ' + lowerFirst(same.title) + ' (for ' + same.reasons.map(lowerFirst).join('; ') + '), which worked against what you felt.');
        same = null;
      }
      if (same && same.dir !== j.dir) {
        j.verdict = 'against'; j.reasons.unshift('The app suggests the opposite (' + lowerFirst(same.title) + ') for ' + same.reasons.map(lowerFirst).join('; ') + '.');
        heldBack.push(j); continue;
      }
      if (same) { same.yours = true; same.primary = true; same.score += 0.3; same.ideaVerdict = j.verdict; j.merged = same; continue; }
      const rule = f0 ? ruleFor(f0).find((o) => o.role === j.role && o.dir === j.dir) : null;
      const change = buildChange(j.role, j.dir, j.params, 1);
      const s = {
        key: j.role + '|' + (j.axle || ''), blockKey: j.key, role: j.role, axle: j.axle, dir: j.dir, title: change.cappedAt != null ? change.text : j.title,
        amount: change.cappedAt != null ? '' : change.by, targetKey: f0 ? STA.learning.targetKey(f0) : j.aim === 'pace' ? 'pace' : null, learned: 0,
        paramIds: j.params.map((p) => p.id), current: SU().describe(j.params), change, effect: rule ? rule.effect : 'Your idea.', cost: rule ? rule.cost : '',
        reasons: [j.aim === 'pace' ? 'Lap time' : f0 ? f0.title : 'Your idea'], findingIds: j.helps.map((f) => f.id), confidence: j.verdict === 'good' ? 'medium' : 'low',
        primary: j.verdict === 'good', yours: true, ideaVerdict: j.verdict, score: (f0 ? f0.severity : 0.4) * (j.verdict === 'good' ? 1.1 : 0.7),
      };
      applyHistory(s, outcomes);
      byKey.set(s.key, s); suggestions.push(s); j.merged = s;
    }
    return { judged, heldBack };
  }

  function proposeSetup(setup, suggestions, name) {
    const c = SU().clone(setup, { name: name || (setup.name + ' – revised'), source: 'advice', parentId: setup.id, status: 'in progress' });
    for (const s of suggestions) {
      for (const p of c.params) {
        if (s.paramIds.indexOf(p.id) < 0) continue;
        const r = SU().applyChange(p, Object.assign({ why: s.reasons[0] }, s.change));
        if (r.atLimit) p.note = 'Already at the end of its range; ' + s.change.text.toLowerCase() + ' is not possible.';
      }
    }
    return SU().refresh(c);
  }

  STA.advisor = { advise, judgeIdea, proposeSetup, CONTEST, contestText, ROLE, RULES, SHIFT, DRIVE, shiftOf, stateOf, harmOf, aeroHold, buildChange, ruleFor, titleFor, labelFor, equivalents, resolve, blockKey, lapSays, againstStreak, TRACK_BOUND, LAP_HOLD, LAP_LEAN, TIE, breakTies };
})(typeof window !== 'undefined' ? window : globalThis);
