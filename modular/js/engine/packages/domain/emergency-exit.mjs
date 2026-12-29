// Emergency exit rule from TU-REQ-001, p.11.
function emergencyExitTarget(round, threat, modifier=0) {
  if (![round,threat,modifier].every(Number.isSafeInteger) || round<0 || threat<0) throw new RangeError('Invalid escape parameters');
  return Math.max(1,Math.min(20,round+threat+modifier));
}
function emergencyExitCheck({round,threat,modifier=0,roll,unlocked}) {
  if(typeof unlocked!=='boolean'||!Number.isInteger(roll)||roll<1||roll>20) throw new RangeError('Invalid escape check');
  const target=emergencyExitTarget(round,threat,modifier);
  return {target,success:unlocked&&roll>=target};
}

export { emergencyExitTarget,emergencyExitCheck };
