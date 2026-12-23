// Curated example title information, not a provider catalog or availability check.
export interface CatalogPreviewItem {
  id: number; title: string; image: string; category: string; releaseYear: number;
  type: 'movie' | 'tv' | 'sports' | 'live' | 'special'; description: string;
  heroImage?: string; heroTitleImage?: string; posterWidth?: number; posterHeight?: number; featuredLabel?: string; sourceUrl?: string; brightness?: number; saturation?: number; contrast?: number;
  cast: readonly string[];
}

const previousCatalogPreviewItems: readonly CatalogPreviewItem[] = [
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

export const catalogPreviewItems: readonly CatalogPreviewItem[] = [
  {
    "id": 601,
    "title": "Michael",
    "image": "/featured/dec2026/michael-poster.jpg",
    "posterWidth": 1050,
    "posterHeight": 1551,
    "heroImage": "/featured/dec2026/michael-hero-clean.png",
    "heroTitleImage": "/featured/dec2026/michael-title-signature.jpg",
    "category": "Music / Biography",
    "releaseYear": 2026,
    "type": "movie",
    "featuredLabel": "2026 film",
    "description": "The music drama follows Michael Jackson’s journey from his early years with the Jackson 5 to becoming a globally recognized pop performer.",
    "cast": [
      "Jaafar Jackson",
      "Nia Long",
      "Colman Domingo",
      "Miles Teller"
    ],
    "sourceUrl": "https://www.michael-the-movie.com/synopsis/",
    "brightness": 1.04,
    "saturation": 1.02
  },
  {
    "id": 602,
    "title": "Beyond the Gates",
    "image": "/featured/dec2026/beyond-listing.jpg",
    "posterWidth": 1400,
    "posterHeight": 2100,
    "heroImage": "/featured/dec2026/beyond-wide.jpg",
    "category": "Daytime Drama",
    "releaseYear": 2026,
    "type": "live",
    "featuredLabel": "CBS • Season 2",
    "description": "The wealthy Dupree family navigates secrets, rivalries and romance within an exclusive Maryland community outside Washington, D.C.",
    "cast": [
      "Tamara Tunie",
      "Clifton Davis",
      "Karla Mosley",
      "Daphnee Duplaix"
    ],
    "sourceUrl": "https://www.cbs.com/shows/beyond-the-gates/",
    "brightness": 1.07,
    "saturation": 1.03
  },
  {
    "id": 603,
    "title": "Only Murders in London",
    "image": "/featured/dec2026/only-poster-optimized.jpg",
    "posterWidth": 832,
    "posterHeight": 1228,
    "heroImage": "/featured/dec2026/only-wide-optimized.jpg",
    "category": "Mystery / Comedy",
    "releaseYear": 2026,
    "type": "tv",
    "featuredLabel": "Season 6",
    "description": "Charles, Oliver and Mabel take their true-crime investigation across the Atlantic to London, where a new mystery draws them into unfamiliar territory.",
    "cast": [
      "Steve Martin",
      "Martin Short",
      "Selena Gomez"
    ],
    "sourceUrl": "https://press.hulu.com/shows/only-murders-in-the-building/",
    "brightness": 1.04,
    "saturation": 1.03
  },
  {
    "id": 604,
    "title": "By Any Means",
    "image": "/featured/dec2026/by-any-means-poster.webp",
    "posterWidth": 1400,
    "posterHeight": 2100,
    "heroImage": "/featured/dec2026/by-any-means-wide.webp",
    "category": "Crime / Thriller",
    "releaseYear": 2026,
    "type": "movie",
    "featuredLabel": "December streaming release",
    "description": "In the 1960s, an FBI agent joins forces with an unexpected ally to investigate the murders of civil rights leaders.",
    "cast": [
      "Yahya Abdul-Mateen II",
      "Mark Wahlberg",
      "Nicole Beharie"
    ],
    "sourceUrl": "https://www.paramountplus.com/movies/video/ALVE01M5FZ4WCJET3TQ42BMEZYM2TY/",
    "brightness": 1.07,
    "saturation": 1.01
  },
  {
    "id": 605,
    "title": "Marshals",
    "image": "/featured/dec2026/marshals-listing.jpg",
    "posterWidth": 1400,
    "posterHeight": 2100,
    "heroImage": "/featured/dec2026/marshals-wide.jpg",
    "category": "Western / Crime",
    "releaseYear": 2026,
    "type": "live",
    "featuredLabel": "CBS • Season 2",
    "description": "Kayce Dutton takes on a new chapter in Montana as part of a U.S. Marshals team, balancing demanding law-enforcement work and family ties.",
    "cast": [
      "Luke Grimes",
      "Logan Marshall-Green",
      "Arielle Kebbel",
      "Ash Santos",
      "Tatanka Means"
    ],
    "sourceUrl": "https://www.cbs.com/shows/marshals/",
    "brightness": 1.15,
    "saturation": 1.02
  },
  {
    "id": 606,
    "title": "Maxton Hall – The World Between Us",
    "image": "/featured/dec2026/maxton-portrait-enhanced.png",
    "posterWidth": 1024,
    "posterHeight": 1536,
    "heroImage": "/featured/dec2026/maxton-wide.jpg",
    "category": "Romance / Drama",
    "releaseYear": 2026,
    "type": "tv",
    "featuredLabel": "Season 3",
    "description": "Ruby and James face difficult choices about their relationship and their futures in the final season of the school-set romantic drama.",
    "cast": [
      "Harriet Herbig-Matten",
      "Damian Hardung",
      "Sonja Weißer"
    ],
    "sourceUrl": "https://www.primevideo.com/detail/0QLSFJPFR39IUZVB490POFMPZJ?tr=us",
    "brightness": 1.03,
    "saturation": 1.03
  },
  {
    "id": 607,
    "title": "The Man with the Bag",
    "image": "/featured/dec2026/bag-press-2.jpg",
    "posterWidth": 1600,
    "posterHeight": 2400,
    "heroImage": "/featured/dec2026/bag-wide.jpg",
    "category": "Holiday / Comedy",
    "releaseYear": 2026,
    "type": "movie",
    "featuredLabel": "December premiere",
    "description": "When Santa’s magical bag disappears, a former thief joins an unlikely holiday heist to recover it and save Christmas.",
    "cast": [
      "Arnold Schwarzenegger",
      "Alan Ritchson",
      "Awkwafina"
    ],
    "sourceUrl": "https://www.primevideo.com/detail/0KNW7EGFPTSTAD0R3T05LT9JVU?tr=us",
    "brightness": 1.04,
    "saturation": 1.03
  },
  {
    "id": 608,
    "title": "The Price Is Right",
    "image": "/featured/dec2026/price-listing.jpg",
    "posterWidth": 1400,
    "posterHeight": 2100,
    "heroImage": "/featured/dec2026/price-wide.jpg",
    "category": "Game Show",
    "releaseYear": 2026,
    "type": "live",
    "featuredLabel": "CBS • Weekdays",
    "description": "Drew Carey welcomes contestants to guess prices, play classic games and compete for prizes in the long-running daytime game show.",
    "cast": [
      "Drew Carey",
      "George Gray",
      "Rachel Reynolds"
    ],
    "sourceUrl": "https://www.cbs.com/shows/the_price_is_right/",
    "brightness": 1.0,
    "saturation": 1.0
  },
  {
    "id": 609,
    "title": "Tulsa King",
    "image": "/featured/dec2026/tulsa-official-poster.jpg",
    "posterWidth": 600,
    "posterHeight": 900,
    "heroImage": "/featured/dec2026/tulsa-wide.webp",
    "category": "Crime / Drama",
    "releaseYear": 2026,
    "type": "tv",
    "featuredLabel": "Season 4",
    "description": "Dwight Manfredi works to maintain his criminal empire in Oklahoma as loyalties, business deals and rivalries put pressure on his crew.",
    "cast": [
      "Sylvester Stallone",
      "Martin Starr",
      "Jay Will"
    ],
    "sourceUrl": "https://www.paramountplus.com/shows/tulsa-king/",
    "brightness": 1.1,
    "saturation": 1.03
  }
];


/** Archived award-event artwork, retained for existing detail links. */
export const awardCatalogPreviewItems: readonly CatalogPreviewItem[] = [
  {
    id: 610,
    title: "83rd Golden Globe Awards (2026)",
    image: "/featured/awards/83rd-golden-globe-awards-2026.webp",
    posterWidth: 1024,
    posterHeight: 1536,
    category: "Awards Ceremony",
    releaseYear: 2026,
    type: "special",
    featuredLabel: "2026 ceremony",
    description: "An annual celebration honoring outstanding achievements in film and television, hosted by Nikki Glaser on January 11, 2026.",
    cast: ["Nikki Glaser"],
    sourceUrl: "https://goldenglobes.com/articles/the-83rd-annual-golden-globes-to-air-sunday-january-11-2026-on-cbs-hosted-by-nikki-glaser/"
  },
  {
    id: 611,
    title: "32nd Annual Actor Awards (2026)",
    image: "/featured/awards/32nd-actor-awards-2026.webp",
    posterWidth: 1024,
    posterHeight: 1536,
    category: "Awards Ceremony",
    releaseYear: 2026,
    type: "special",
    featuredLabel: "Presented by SAG-AFTRA",
    description: "The annual SAG-AFTRA ceremony honoring outstanding film and television acting performances, hosted by Kristen Bell on March 1, 2026.",
    cast: ["Kristen Bell"],
    sourceUrl: "https://www.actorawards.org/media/news/releases/32nd-annual-actor-awards-presented-sag-aftra-reveals-official-trailer-and-key"
  }
];

/** Current broadcast sitcoms, independent of the hero and rotating catalog. */
export const sitcomLiveTvPosterItems: readonly CatalogPreviewItem[] = [
  {
    id: 612,
    title: "Georgie & Mandy’s First Marriage",
    image: "/featured/live-tv/georgie-and-mandy.webp",
    posterWidth: 800,
    posterHeight: 1200,
    category: "Comedy",
    releaseYear: 2026,
    type: "live",
    featuredLabel: "CBS • Season 3",
    description: "Georgie and Mandy navigate young parenthood, marriage and family life in Texas.",
    cast: ["Montana Jordan", "Emily Osment", "Rachel Bay Jones", "Will Sasso"],
    sourceUrl: "https://www.cbs.com/shows/georgie-and-mandys-first-marriage/",
    brightness: 1.02, saturation: 1.01, contrast: 1.03
  },
  {
    id: 613,
    title: "Abbott Elementary",
    image: "/featured/live-tv/abbott-elementary.webp",
    posterWidth: 800,
    posterHeight: 1000,
    category: "Comedy",
    releaseYear: 2026,
    type: "live",
    featuredLabel: "ABC • Season 6",
    description: "A dedicated group of teachers navigates the daily challenges of an underfunded Philadelphia public elementary school.",
    cast: ["Quinta Brunson", "Tyler James Williams", "Janelle James", "Sheryl Lee Ralph", "Lisa Ann Walter"],
    sourceUrl: "https://abc.com/show/e4f28254-2fc4-4cc1-b9bb-eee0564c178e/about-the-show",
    brightness: 1.02, saturation: 1.06, contrast: 1.05
  }
];

// The homepage catalog carousel is for rotating movie and series posters only.
// Current live programs share the fixed Live TV poster grid.
export const catalogSliderItems = catalogPreviewItems.filter(item => item.type !== 'live');
export const liveTvPosterItems = [...catalogPreviewItems.filter(item => item.type === 'live'), ...sitcomLiveTvPosterItems];

export function findCatalogPreview(type: string | undefined, id: string | undefined) {
  if (!id || !/^[1-9]\d*$/.test(id)) return undefined;
  const number = Number(id);
  if (!Number.isSafeInteger(number)) return undefined;
  return [...catalogPreviewItems, ...sitcomLiveTvPosterItems, ...awardCatalogPreviewItems, ...previousCatalogPreviewItems].find(item => item.id === number && item.type === type);
}

