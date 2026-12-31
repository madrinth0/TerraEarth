import type { Quest } from './types';

/** Short things to do at any time and as often as liked, for money and a better score. */
export const JOBS: readonly Quest[] = [
  { id: 'job:rain', title: 'Falling Stars', summary: 'Hot coals are dropping on a street lamp. Shoot them out of the sky.', again: true, job: { by: 'missed', gold: 0, silver: 1, pay: 90 }, steps: [
    { kind: 'rain', goal: 'Shoot the coals before they reach the lamp', waves: [5, 7, 9] }] },
  { id: 'job:thief', title: 'Stop, Thief', summary: 'Somebody has an ombari purse and four fast feet. Catch them three times; a spark trips them up.', again: true, job: { by: 'time', gold: 16, silver: 28, pay: 80 }, steps: [
    { kind: 'chase', goal: 'Catch the thief', who: 'ombari', catches: 3 }] },
  { id: 'job:lights', title: 'Every Light Is Green', summary: 'Ten lights across town. Run, fly or take a car: nobody has said that you may not.', again: true, job: { by: 'time', gold: 45, silver: 80, pay: 90 }, steps: [
    { kind: 'race', goal: 'Reach the first light to begin', marks: 10, gap: 55, seconds: 150 }] },
  { id: 'job:dolls', title: 'Doll Season', summary: 'Four waves of copper dolls who have not been told that the war is over.', again: true, job: { by: 'time', gold: 70, silver: 110, pay: 140 }, steps: [
    { kind: 'fight', goal: 'Put out the dolls', foe: 'puppet', waves: [2, 3, 4, 5] }] },
  { id: 'job:letters', title: 'Second Post', summary: 'The wind has the evening letters again. Catch all ten.', again: true, job: { by: 'time', gold: 45, silver: 80, pay: 70 }, steps: [
    { kind: 'gather', goal: 'Catch the letters', count: 10, spread: 38, drift: 4 }] },
  { id: 'job:echo', title: 'Say It Back', summary: 'Six lights play a tune, one note longer each time. Play it back up to eight.', again: true, job: { by: 'time', gold: 75, silver: 110, pay: 80 }, steps: [
    { kind: 'order', goal: 'Touch the lights in the order they lit', marks: 6, length: 8 }] },
];
