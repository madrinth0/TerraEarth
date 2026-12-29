import type { GodPowerMode } from '../types';

/** Every god tool, in menu order: the desktop panel and the headset menu both draw themselves from this. */
export const GOD_TOOLS: ReadonlyArray<{ id: GodPowerMode; label: string; about: string; color: string }> = [
  { id: 'grab-throw', label: 'Grab & Throw', about: 'Pick up anything and hurl it', color: '#ef4444' },
  { id: 'meteor', label: 'Meteor Strike', about: 'Call a burning rock down where you point', color: '#ef4444' },
  { id: 'lightning', label: 'Lightning', about: 'Strike with a bolt from the sky', color: '#ef4444' },
  { id: 'gravity-well', label: 'Gravity Well', about: 'Hold to draw everything together', color: '#ef4444' },
  { id: 'shockwave', label: 'Shockwave', about: 'Slam the ground and flatten what is near', color: '#ef4444' },
  { id: 'black-hole', label: 'Black Hole', about: 'Hold to open a hole that swallows the street', color: '#a855f7' },
  { id: 'tornado', label: 'Tornado', about: 'Send a twister through the city', color: '#a855f7' },
  { id: 'laser-beam', label: 'Heat Laser', about: 'Cut through whatever you look at', color: '#ef4444' },
  { id: 'freeze-ray', label: 'Freeze Ray', about: 'Stop things cold', color: '#38bdf8' },
  { id: 'nuke', label: 'Nuke', about: 'One bomb, one mushroom cloud, no block left', color: '#f59e0b' },
  { id: 'earthquake', label: 'Earthquake', about: 'Split the ground from here to there', color: '#f59e0b' },
  { id: 'tsunami', label: 'Tsunami', about: 'A wave as tall as the houses comes from behind you', color: '#38bdf8' },
  { id: 'invasion', label: 'Invasion', about: 'Raiders come down and take the street apart', color: '#a855f7' },
  { id: 'incursion', label: 'Incursion', about: 'Another Earth comes down on this one', color: '#f59e0b' },
];
