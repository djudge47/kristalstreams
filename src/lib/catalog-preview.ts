// Curated example title information, not a provider catalog or availability check.
export interface CatalogPreviewItem {
  id: number; title: string; image: string; category: string; releaseYear: number;
  type: 'movie' | 'tv' | 'sports'; description: string;
  cast: readonly string[];
}

export const catalogPreviewItems: readonly CatalogPreviewItem[] = [
  {
    "id": 501,
    "title": "Sinners",
    "image": "https://media.themoviedb.org/t/p/w1280/4CkZl1LK6a5rXBqJB2ZP77h3N5i.jpg",
    "category": "Horror",
    "releaseYear": 2025,
    "type": "movie",
    "description": "In 1932 Mississippi, twin brothers Smoke and Stack come home hoping to start over. They open a juke joint, where a night of blues and celebration draws something dangerous to their door. As the crowd realizes what has found them, the brothers must fight to protect the people they brought together.",
    "cast": ["Michael B. Jordan", "Hailee Steinfeld", "Miles Caton", "Jack O’Connell", "Wunmi Mosaku", "Delroy Lindo"]
  },
  {
    "id": 502,
    "title": "Mickey 17",
    "image": "https://media.themoviedb.org/t/p/w1280/edKpE9B5qN3e559OuMCLZdW1iBZ.jpg",
    "category": "Sci-Fi",
    "releaseYear": 2025,
    "type": "movie",
    "description": "Mickey Barnes signs up as an expendable worker on a mission to colonize an icy planet. When a dangerous assignment kills him, the crew prints a replacement with his memories. After one mission, two versions of Mickey are alive at once, forcing him to reckon with the rules of a system that treats him as disposable.",
    "cast": ["Robert Pattinson", "Naomi Ackie", "Steven Yeun", "Toni Collette", "Mark Ruffalo"]
  },
  {
    "id": 503,
    "title": "Superman",
    "image": "https://media.themoviedb.org/t/p/w1280/wPLysNDLffQLOVebZQCbXJEv6E6.jpg",
    "category": "Action",
    "releaseYear": 2025,
    "type": "movie",
    "description": "Clark Kent tries to live by the values he learned growing up in Smallville while using his powers to help people as Superman. When Lex Luthor turns public opinion against him, Clark has to decide what kind of hero he wants to be. Journalist Lois Lane follows the story as the stakes rise.",
    "cast": ["David Corenswet", "Rachel Brosnahan", "Nicholas Hoult"]
  },
  {
    "id": 504,
    "title": "A Minecraft Movie",
    "image": "https://media.themoviedb.org/t/p/w1280/yFHHfHcUgGAxziP1C3lLt0q2T4s.jpg",
    "category": "Adventure",
    "releaseYear": 2025,
    "type": "movie",
    "description": "Four unlikely companions are pulled through a portal into the Overworld, a block-built realm where imagination and practical skills can keep you alive. They team up with an experienced crafter named Steve, learning to build, improvise, and fend off the world's creatures as they search for a way home.",
    "cast": ["Jason Momoa", "Jack Black", "Emma Myers", "Danielle Brooks", "Sebastian Eugene Hansen", "Jennifer Coolidge"]
  },
  {
    "id": 505,
    "title": "Severance",
    "image": "https://media.themoviedb.org/t/p/w1280/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg",
    "category": "Thriller",
    "releaseYear": 2025,
    "type": "tv",
    "description": "At Lumon Industries, an experimental procedure splits employees’ work memories from their lives outside the office. After testing the boundaries of that division, Mark and his teammates return to work with new questions about what Lumon is hiding. Season two follows the consequences on both sides of the split.",
    "cast": ["Adam Scott", "Britt Lower", "Patricia Arquette", "John Turturro", "Zach Cherry", "Tramell Tillman"]
  },
  {
    "id": 506,
    "title": "Andor",
    "image": "https://media.themoviedb.org/t/p/w1280/khZqmwHQicTYoS7Flreb9EddFZC.jpg",
    "category": "Sci-Fi",
    "releaseYear": 2025,
    "type": "tv",
    "description": "Cassian Andor becomes more deeply involved in the growing rebellion against the Galactic Empire. As Imperial surveillance tightens, rebels, politicians, and ordinary people must decide how much they’re willing to risk. The second season traces the years that lead to the events of Rogue One.",
    "cast": ["Diego Luna", "Stellan Skarsgård", "Genevieve O’Reilly", "Denise Gough", "Adria Arjona", "Kyle Soller"]
  },
  {
    "id": 507,
    "title": "The White Lotus",
    "image": "https://media.themoviedb.org/t/p/w1280/gbSaK9v1CbcYH1ISgbM7XObD2dW.jpg",
    "category": "Drama",
    "releaseYear": 2025,
    "type": "tv",
    "description": "At a luxury wellness resort in Thailand, a wealthy family, three longtime friends, and other guests arrive hoping for an escape. The resort staff watch as old resentments surface and private troubles follow the visitors into their holiday. This preview covers the third season of the anthology.",
    "cast": ["Leslie Bibb", "Carrie Coon", "Walton Goggins", "Jason Isaacs", "Michelle Monaghan", "Parker Posey", "Natasha Rothwell"]
  },
  {
    "id": 508,
    "title": "Adolescence",
    "image": "https://media.themoviedb.org/t/p/w1280/20i4nShZZg1g1VFHSB8xpaYM4r7.jpg",
    "category": "Crime",
    "releaseYear": 2025,
    "type": "tv",
    "description": "When 13-year-old Jamie Miller is arrested in connection with the killing of a classmate, his family’s ordinary life is upended. As investigators and a psychologist try to understand what happened, Jamie’s parents confront the distance between the boy they know and the world he inhabits online and at school.",
    "cast": ["Owen Cooper", "Stephen Graham", "Ashley Walters", "Erin Doherty", "Christine Tremarco", "Faye Marsay"]
  }
];

export function findCatalogPreview(type: string | undefined, id: string | undefined) {
  if (!id || !/^[1-9]\d*$/.test(id)) return undefined;
  const number = Number(id);
  if (!Number.isSafeInteger(number)) return undefined;
  return catalogPreviewItems.find(item => item.id === number && item.type === type);
}
