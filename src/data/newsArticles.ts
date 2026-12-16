// Editorially reviewed December 16, 2026. Each story links to the underlying source.
// Photographs are licensed, local, and credited; archival/illustrative images are identified.
export interface NewsSource { name: string; url: string }
export interface NewsPhoto { alt: string; credit: string; source: string; license: string; licenseUrl: string; caption: string; fit: 'cover' | 'contain' }
export interface NewsArticle { id: string; title: string; excerpt: string; category: string; sourceDate: string; image: string; photo: NewsPhoto; featured?: boolean; paragraphs: string[]; sources: NewsSource[] }
export const NEWS_EDITION = 'December 16, 2026';
export const newsArticles: NewsArticle[] = [
  {
    "id": "holiday-nfl-2026",
    "title": "NFL Christmas week: kickoff times and broadcasters",
    "excerpt": "Plan ahead for the Christmas Eve matchup and three Christmas Day games.",
    "category": "Sports",
    "sourceDate": "Dec 15, 2026",
    "image": "/news-images/nfl.webp",
    "featured": true,
    "paragraphs": [
      "The NFL finalized its Week 16 schedule on December 15. Houston visits Philadelphia on Thursday, December 24 at 8:15 p.m. ET on Prime Video. Christmas Day has three games with different rights holders.",
      "Friday, December 25 (Eastern time): Green Bay at Chicago — 1 p.m., Netflix; Buffalo at Denver — 4:30 p.m., Netflix; Los Angeles Rams at Seattle — 8:15 p.m., FOX.",
      "Check the league's current schedule before kickoff. These are the announced US broadcasters, not a guarantee that an event is carried by any particular streaming subscription. Availability may depend on location and service."
    ],
    "sources": [
      {
        "name": "NFL — finalized Week 16 schedule",
        "url": "https://media.nfl.com/content/dam/communications/documents/2026/Week%2016%20Schedule%20Announcement.pdf#page=1"
      },
      {
        "name": "NFL — current schedules",
        "url": "https://www.nfl.com/schedules"
      }
    ],
    "photo": {
      "alt": "Philadelphia Eagles attempting a field goal in a packed NFL stadium",
      "credit": "All-Pro Reels",
      "source": "https://commons.wikimedia.org/wiki/File:Jake_Elliot_Field_Goal.jpg",
      "license": "CC BY-SA 2.0",
      "licenseUrl": "https://creativecommons.org/licenses/by-sa/2.0/",
      "caption": "Archive: Eagles vs. Washington, December 2021.",
      "fit": "cover"
    }
  },
  {
    "id": "fire-tv-vega-2026",
    "title": "New Fire TV Sticks bring an important compatibility change",
    "excerpt": "Amazon's latest Fire TV hardware uses Vega OS. Check your exact model before changing streaming devices.",
    "category": "Technology",
    "sourceDate": "Sep 30, 2026",
    "image": "/news-images/fire.webp",
    "featured": true,
    "paragraphs": [
      "Amazon introduced a slimmer third-generation Fire TV Stick 4K on September 30, with Wi-Fi 6 and support for 4K output. It runs Amazon's Vega operating system, rather than Android-based Fire OS.",
      "Amazon's developer documentation also lists the 2026 Fire TV Stick HD among Vega OS 2.0 devices. The Android API level is listed as not applicable for these models. Existing Android APKs should not be assumed compatible with Vega.",
      "If your current streaming device works, there is no need to replace it based on this announcement. Check the exact generation and operating system before buying a new device, and ask Kristal Streams support about compatibility."
    ],
    "sources": [
      {
        "name": "Amazon — Fire TV hardware announcement",
        "url": "https://www.aboutamazon.com/news/devices/fire-tv-stick-4k-new-remote"
      },
      {
        "name": "Amazon Developers — Fire OS device overview",
        "url": "https://www.developer.amazon.com/docs/fire-tv/fire-os-overview"
      }
    ],
    "photo": {
      "alt": "Amazon Fire TV Stick 4K Max with Alexa remote and HDMI extender",
      "credit": "Rup",
      "source": "https://commons.wikimedia.org/wiki/File:Remote_controll_%26_Amazon_Stick_4K_Max_%26_HDMI_Extension_cable.jpg",
      "license": "CC BY-SA 4.0",
      "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
      "caption": "Archive: 2021 Fire TV Stick 4K Max, not the 2026 Vega model.",
      "fit": "cover"
    }
  },
  {
    "id": "nielsen-fall-2026",
    "title": "Live sports shape fall television viewing",
    "excerpt": "Nielsen's December report highlights the return of football and baseball playoffs, alongside a change in how it measures viewing.",
    "category": "Industry",
    "sourceDate": "Dec 15, 2026",
    "image": "/news-images/industry.webp",
    "featured": true,
    "paragraphs": [
      "Nielsen released its September and October television-viewing reports together on December 15. It reported increased broadcast viewing during both months, with football, baseball playoffs and returning broadcast series helping drive the shift.",
      "Nielsen also changed its measurement methodology starting in September. That means comparisons with earlier periods must be interpreted carefully; the results are not a simple apples-to-apples trend.",
      "The takeaway for viewers is that both traditional television and streaming remain important ways to watch major events. Check the official rights holder for each event before making viewing plans."
    ],
    "sources": [
      {
        "name": "Nielsen — September and October 2026 report",
        "url": "https://www.nielsen.com/news-center/2026/media-distributor-gauge-sep-oct-2026/"
      }
    ],
    "photo": {
      "alt": "Viewers watching a basketball game on a large projection screen in a home theater",
      "credit": "Valerion 4K Projector",
      "source": "https://unsplash.com/photos/people-watch-a-basketball-game-on-a-large-screen-YgonMNe1joo",
      "license": "Unsplash",
      "licenseUrl": "https://unsplash.com/license",
      "caption": "Illustrative home sports-viewing photo.",
      "fit": "cover"
    }
  },
  {
    "id": "youtube-on-tv-2026",
    "title": "YouTube adds more ways to interact from the couch",
    "excerpt": "Its December recap covers television comments, image posts and phone companion features.",
    "category": "Features",
    "sourceDate": "Dec 15, 2026",
    "image": "/news-images/youtube.webp",
    "paragraphs": [
      "YouTube's December 15 year-end recap describes new ways to use its service on television screens. Viewers can see image posts, dictate comments with a compatible remote microphone, and use a signed-in phone as a companion.",
      "The companion feature lets viewers interact with videos and comments without interrupting playback on the television. YouTube also reports that it expanded conversational search to TVs and gaming consoles earlier this year.",
      "These features belong to YouTube and may depend on device, app version and account availability. They illustrate how streaming services are making living-room viewing more interactive."
    ],
    "sources": [
      {
        "name": "YouTube Insider — 2026 television recap",
        "url": "https://blog.youtube/news-and-events/best-youtube-on-tv-2026/"
      }
    ],
    "photo": {
      "alt": "YouTube displayed on a smartphone beside a larger television screen",
      "credit": "Zulfugar Karimov",
      "source": "https://unsplash.com/photos/smartphone-displaying-youtube-premium-next-to-tv-screen-WRJj-nSM2u0",
      "license": "Unsplash",
      "licenseUrl": "https://unsplash.com/license",
      "caption": "Illustrative YouTube phone and television photo.",
      "fit": "cover"
    }
  },
  {
    "id": "google-tv-year-end-2026",
    "title": "Google TV highlights the year's favorite entertainment",
    "excerpt": "The Best of 2026 collections help viewers discover movies, shows and music.",
    "category": "Features",
    "sourceDate": "Dec 9, 2026",
    "image": "/news-images/google.webp",
    "paragraphs": [
      "Google announced its 2026 year-end entertainment collections on December 9. The collections bring popular movies, television series and music together on supported Google TV home screens and in its mobile app.",
      "Viewers can explore recommendations and save titles to their Google TV watchlist. A United States recommendation row using Gemini was also announced.",
      "The collections are a discovery feature: listing a title does not mean it is included in a user's existing subscriptions. Individual viewing options and availability depend on the service."
    ],
    "sources": [
      {
        "name": "Google — Best of 2026 on Google TV",
        "url": "https://blog.google/products-and-platforms/platforms/google-tv/google-tv-annual-recap-2026/"
      }
    ],
    "photo": {
      "alt": "White Chromecast with Google TV and its matching voice remote",
      "credit": "Victor Carvalho",
      "source": "https://unsplash.com/photos/a-white-video-game-controller-mYdDgr75FL4",
      "license": "Unsplash",
      "licenseUrl": "https://unsplash.com/license",
      "caption": "Chromecast with Google TV; illustrative device photo.",
      "fit": "cover"
    }
  },
  {
    "id": "nba-christmas-2026",
    "title": "NBA Christmas Day: five games on the holiday slate",
    "excerpt": "The NBA has announced a five-game Christmas schedule on ABC and ESPN.",
    "category": "Sports",
    "sourceDate": "Schedule reviewed Dec 16, 2026",
    "image": "/news-images/nba.webp",
    "paragraphs": [
      "The NBA's official Christmas Day schedule lists five matchups for December 25, with games available through ABC, ESPN and the ESPN app under the announced US broadcast arrangements.",
      "All listed times are Eastern: San Antonio at New York (noon), Miami at Boston (2:30 p.m.), Philadelphia at Los Angeles Lakers (5 p.m.), Oklahoma City at Minnesota (8 p.m.), and Denver at Golden State (10:30 p.m.).",
      "Check the league or broadcaster before game time for the current schedule and access requirements. This is a viewing guide, not a promise that a particular subscription includes these games."
    ],
    "sources": [
      {
        "name": "NBA — Christmas Day schedule",
        "url": "https://www.nba.com/christmas/schedule"
      },
      {
        "name": "NBA — national television schedule",
        "url": "https://cdn.nba.com/manage/2026/08/2026-27-NBA-Regular-Season-National-TV-Schedule.pdf#page=2"
      }
    ],
    "photo": {
      "alt": "Orlando Magic and Milwaukee Bucks players competing in an NBA game on an indoor arena court",
      "credit": "Michael Barera",
      "source": "https://commons.wikimedia.org/wiki/File:Orlando_Magic_vs._Milwaukee_Bucks_December_2024_09_(in-game_action).jpg",
      "license": "CC BY-SA 4.0",
      "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
      "caption": "Archive: Magic vs. Bucks, December 2024.",
      "fit": "cover"
    }
  },
  {
    "id": "android-tv-64-bit-2026",
    "title": "Android TV moves toward 64-bit app compatibility",
    "excerpt": "A Google Play requirement that took effect in August affects new or updated TV apps that use native code.",
    "category": "Technology",
    "sourceDate": "Requirement effective Aug 1, 2026",
    "image": "/news-images/chip.webp",
    "paragraphs": [
      "Google announced in August 2025 that, starting August 1, 2026, TV apps submitted to Google Play with native code must provide 64-bit ARM builds alongside their 32-bit counterparts.",
      "The requirement prepares the platform for upcoming 64-bit Google TV and Android TV hardware. For native apps targeting Android 15 or higher, Google also specifies compatibility with 16 KB memory pages.",
      "This is an app distribution requirement, not an instruction to remove a working app or a guarantee that all devices have changed architecture. Users should keep working installations and check device compatibility before switching to a new model."
    ],
    "sources": [
      {
        "name": "Android Developers — 64-bit TV app compatibility",
        "url": "https://android-developers.googleblog.com/2025/08/64-bit-app-compatibility-for-google-tv-android-tv.html?debug=true"
      }
    ],
    "photo": {
      "alt": "Detailed close-up of microchips and circuits on a blue electronic board",
      "credit": "Ivan Chumak",
      "source": "https://www.pexels.com/photo/close-up-of-electronics-circuit-board-components-40342987/",
      "license": "Pexels",
      "licenseUrl": "https://www.pexels.com/license/",
      "caption": "Illustrative microprocessor circuitry.",
      "fit": "cover"
    }
  },
  {
    "id": "google-tv-playback-tips-2026",
    "title": "Quick checks when Google TV playback slows down",
    "excerpt": "Start with updates, a restart and cache-only troubleshooting before considering more disruptive changes.",
    "category": "Streaming Tips",
    "sourceDate": "Guide reviewed Dec 16, 2026",
    "image": "/news-images/tips.webp",
    "paragraphs": [
      "Google's official support guide recommends restarting slow or unresponsive Google TV devices and checking available app updates. The device's system-update option can be found under Settings, System, About on supported models.",
      "If playback trouble is limited to one app, clearing only that app's cache may help. Avoid clearing app data or reinstalling a working streaming app unnecessarily, as doing so may remove saved sign-in details.",
      "If the issue continues, contact support with your device model and a description of the playback problem. Do not send your password."
    ],
    "sources": [
      {
        "name": "Google TV Help — slow or laggy device",
        "url": "https://support.google.com/googletv/answer/12364830?hl=en"
      },
      {
        "name": "Google TV Help — playback troubleshooting",
        "url": "https://support.google.com/googletv/answer/10031689?hl=en"
      }
    ],
    "photo": {
      "alt": "A person using the white Google TV remote control",
      "credit": "Travis",
      "source": "https://unsplash.com/photos/a-person-holding-a-remote-control-in-their-hand-dZGQp0LPWf8",
      "license": "Unsplash",
      "licenseUrl": "https://unsplash.com/license",
      "caption": "Google TV remote in use.",
      "fit": "cover"
    }
  }
];
export const categories = ['All', ...new Set(newsArticles.map(article => article.category))];
