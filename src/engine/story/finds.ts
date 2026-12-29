/**
 * Things left lying about that nobody mentions. Each is a faint light, seen only from near by, and it is
 * read by standing over it. Eight of them open a tale that is on no list.
 */
export interface Find {
  id: string;
  /** A city, a world, `x:` and a kind of world for any such one, or `x:any`. */
  place: string;
  /** From where visitors arrive: bearing in turns, and metres. */
  turn: number; far: number;
  title: string; text: string;
}
export const ENOUGH = 8;

export const FINDS: readonly Find[] = [
  { id: 'ny', place: 'new-york', turn: 0.62, far: 74, title: 'Scratched into a kerb', text: 'SOMEBODY LIT THIS. If you can read it, so could I. Keep looking down. Everybody else looks up here.' },
  { id: 'ny2', place: 'new-york', turn: 0.18, far: 190, title: 'A lift inspection card', text: 'Floors: 40. Floors visited by nobody: 1. Inspector\'s remark: it hums. Passed as safe. Passed as very safe. Please stop asking.' },
  { id: 'london', place: 'london', turn: 0.4, far: 96, title: 'A plaque, very small', text: 'On this spot in 1851 nothing happened, and was seen to happen by a tall stranger in a coat of shells, who wrote it down.' },
  { id: 'paris', place: 'paris', turn: 0.83, far: 120, title: 'A page from a notebook', text: 'I have painted the same street from two windows. In one there is a second moon. I sold that one cheaply. I should not like to be asked about it.' },
  { id: 'tokyo', place: 'tokyo', turn: 0.29, far: 88, title: 'A lost-property tag', text: 'Item: one umbrella, one shoe, one minute (unclaimed). Kept for a year. Then returned to whoever needed it.' },
  { id: 'rome', place: 'rome', turn: 0.55, far: 105, title: 'Cut into old stone, upside down', text: 'The masons with three legs were paid in salt and left before dawn. They would not say what the wall was for. They said: later.' },
  { id: 'giza', place: 'giza', turn: 0.71, far: 230, title: 'A stone that clicks', text: 'One block here sits loose. It has always sat loose. Below it somebody has written, in no hurry: this is my aunt.' },
  { id: 'canyon', place: 'grand-canyon', turn: 0.12, far: 140, title: 'A line in the rock', text: 'Between two layers, a million years apart, there is one the thickness of a hair. It is warm. For about an hour, once, this river ran the other way.' },
  { id: 'park', place: 'disneyland', turn: 0.9, far: 85, title: 'Under a bench', text: 'Maintenance log. The lights came on by themselves again. They were in the right order. We have decided to be pleased.' },
  { id: 'reykjavik', place: 'reykjavik', turn: 0.35, far: 110, title: 'Knitted into a scarf', text: 'It is a map. Every stitch is a star and one stitch is dropped. The knitter has marked the place with red wool and the word: sorry.' },
  { id: 'moon', place: 'moon', turn: 0.44, far: 130, title: 'A bookmark', text: 'It lies on the dust with no footprints near it. DUE BACK, it says, and then a date that has not happened yet.' },
  { id: 'mars', place: 'mars', turn: 0.77, far: 150, title: 'A recording, mostly wind', text: 'Day nine hundred. I have stopped sending these to anyone. The hum is louder after dusk. I said good evening to it today. I felt silly. Then I felt better.' },
  { id: 'titan', place: 'titan', turn: 0.21, far: 120, title: 'A bottle with a letter in it', text: 'Dear whoever. I took the other road and it goes here. The lakes are not water and the rain is very slow. No regrets. Bring a coat.' },
  { id: 'europa', place: 'europa', turn: 0.58, far: 115, title: 'A crack that spells something', text: 'From above it is only ice. From here it is one word, eleven kilometres long, in the script of the vesh. It means: nearly.' },
  { id: 'pluto', place: 'pluto', turn: 0.05, far: 140, title: 'A small brass plate', text: 'Meeting point. If separated, wait here. The metal is polished in one place, about the height of a hand, as if somebody had waited for a long time.' },
  { id: 'venus', place: 'venus', turn: 0.66, far: 95, title: 'A melted spoon', text: 'Stamped on the handle: PROPERTY OF THE GREAT FORGE. FIRST AND ONLY. IF FOUND, DO NOT TELL THEM, THEY ARE SO HAPPY.' },
  { id: 'ruin', place: 'x:ruins', turn: 0.31, far: 160, title: 'The last entry', text: 'The sky went thin at noon. He was very polite. He asked our names and got them all right. Then he asked if we would mind the dark. We said that we would.' },
  { id: 'ice', place: 'x:ice', turn: 0.52, far: 110, title: 'A ship\'s bell, frozen in', text: 'No ship. The name on the rim has been worn off by singing. If you put your ear to it you can hear yourself, slightly before you speak.' },
  { id: 'forest', place: 'x:forest', turn: 0.8, far: 120, title: 'Rings in a stump', text: 'Nine hundred rings, all one thickness. And one, near the edge, as wide as a hand: a summer that went on until it was finished.' },
  { id: 'lava', place: 'x:lava', turn: 0.15, far: 100, title: 'Pressed into cooled rock', text: 'Four hand prints of four different kinds, side by side. Underneath: AGREED. Underneath that, smaller, in a fifth hand: about time.' },
  { id: 'any', place: 'x:any', turn: 0.47, far: 210, title: 'A lamp the size of a thumb', text: 'It is not lit. It has never been lit. There is a tag tied to it with string. NOUGHT, it says. AND DO NOT FUSS.' },
  { id: 'between', place: 'tesseract', turn: 0.25, far: 9, title: 'A note stuck to nothing', text: 'I came through here once with a lamp, and I left the door on the latch. If it seems that somebody meant you to get this far, somebody did.' },
];
