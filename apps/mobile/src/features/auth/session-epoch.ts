let currentEpoch = 0;

export function getSessionEpoch(): number {
  return currentEpoch;
}

export function bumpSessionEpoch(): number {
  currentEpoch += 1;
  return currentEpoch;
}

export function resetSessionEpochForTests(): void {
  currentEpoch = 0;
}
