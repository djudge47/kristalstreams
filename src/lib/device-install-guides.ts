export const apkPath = '/downloads/KristalStreams.apk';
export const apkUrl = 'https://www.kristalstream.com' + apkPath;

type Step = { title: string; detail: string; checkpoint?: string };
export type InstallGuide = {
  slug: string;
  title: string;
  description: string;
  group: 'apk' | 'other';
  checklist: string;
  store?: { label: string; url: string };
  steps: readonly Step[];
  troubleshooting: readonly Step[];
};

const step = (title: string, detail: string, checkpoint?: string): Step => ({ title, detail, checkpoint });
const signIn = step('Add your streaming account', 'Open Kristal Streams and choose Xtream Codes if that is the login method in your setup message. Enter a display name, then enter the streaming username, password, and full server URL exactly as supplied, including any port. Select Add User or Login. Your website email and password are for the website dashboard.', 'Your saved user appears in the list. Select it to open the streaming home screen.');
const verifyTv = step('Verify playback and turn off installer access', 'Open Live TV, choose a category, and play one channel. Check picture and sound, then press Back to return to the channel list. Return to the device’s install permissions and switch off access for Downloader.', 'Your first channel plays with picture and sound.');
const verifyMobile = step('Verify playback and turn off installer access', 'Open Live TV, choose a category, and play one channel to confirm picture and sound. Return to the Install unknown apps setting and turn off Allow from this source for Chrome or the Files app you used.', 'Your first channel plays with picture and sound.');
const updateIssue = step('“App not installed” or an update conflict', 'Keep the working copy and saved users. Check available storage and confirm that you downloaded the full file. If an update still fails, send support the device model, the version currently installed, and the exact error. An app with a different signature may require a separate migration plan.');
const loginIssue = step('Login fails after installation', 'Re-enter the streaming login from your setup message. Check capitalization, extra spaces, and the full server URL and port. If the account has not been provisioned or credentials are missing, contact support with your order or trial reference. Keep passwords and full credential URLs private.');
const playbackIssue = step('App opens but a channel will not play', 'Try a second channel in a different category, check internet access on the same device, and restart the device if needed. If all channels fail, send support the channel names, time of the error, and whether the issue is picture, sound, or both.');
const downloader = step('Install Downloader by AFTVnews', 'From Home, use Find or Search and look for Downloader by AFTVnews. Select it in your device’s app store and choose Get or Install. Open Downloader once, then return to Settings. If your model or region lacks it, contact support for an approved alternative.');
const downloadTv = step('Download and install Kristal Streams', 'Open Downloader, select its URL field, and type the direct APK address shown above. Select Go. Wait for the download to finish, then choose Install. When installation finishes, select Open, or choose Done and open Kristal Streams from Apps. If Downloader later asks to delete the installer file, you can delete that file and keep the installed app.', 'The installer says App installed. Open starts Kristal Streams, and the app also appears in Apps.');
const tvInstallIssue = step('Downloader is blocked or Install is missing', 'Confirm the permission is enabled for Downloader itself, then reopen the completed APK from Downloader’s Files section. If a managed profile blocks unknown-app installs or the menu does not exist, send support your exact model and OS version.');
const mobileStart = step('Download the official APK', 'On the device, open this guide in Chrome and tap Download APK. If Chrome asks about keeping an APK, confirm that the download is from www.kristalstream.com before continuing. To reopen it, use Chrome’s menu → Downloads or open Files → Downloads and tap KristalStreams.apk.');
const mobileInstall = step('Install and open the app', 'Return to the downloaded APK, tap Install, and wait for the confirmation. Tap Open or launch Kristal Streams from your app drawer.', 'The installer says App installed, and Kristal Streams appears in your app drawer.');
const browserAccount = step('Open your website account', 'On your device, open a web browser and go to www.kristalstream.com. Select Sign In and use your website email and password. Open Dashboard to check account and setup status, or Support to request help.');
const browserPlayback = step('Confirm the supported playback option', 'Use a player only if it was supplied for your platform in your setup instructions. If you need an approved player, send support the device model and OS version. A website shortcut provides account and support access.');
const hdmi = step('Use a supported HDMI streaming device', 'Connect a supported Fire OS Fire TV or Google TV / Android TV device to a free HDMI port, connect its power adapter, and select that HDMI input with the TV remote. Follow the setup guide for the attached device, using its own remote.');
const preparePlayer = 'Have your Kristal Streams setup message ready. It should identify the streaming server URL, streaming username, and streaming password, or supply an M3U playlist URL. Use only the method and credentials supplied for your account.';
const smartersLogin = step('Choose how to sign in', 'Look at your setup message and choose the option below that matches what you received. If neither option appears on your device, send support a screenshot of the menu with any private details hidden.');
const playerCheck = step('Confirm the guide loaded and test a channel', 'Open Live TV, select a category, then choose one channel. Wait for the picture and sound. If the app offers an Update or Refresh option for channels, use it once when the account loads but the list is empty.', 'A live channel plays with picture and sound.');
const smartersTroubleshooting = [
  step('“Authorization failed,” “Invalid details,” or a server error', 'Enter the server URL exactly as provided, including http:// or https:// and any port. Check the username and password for spaces and capitalization. In Xtream Codes mode, enter the base server URL in the server field. A URL containing a playlist path or username/password parameters belongs in the M3U field only if support provided it as a playlist.'),
  step('The store listing is missing or an app asks for activation', 'Store availability varies by device, country, and model. If the app asks for an activation fee, device key, MAC address, or a provider-branded sign-in, confirm the listing and setup method with support before paying or sharing device information.'),
  playbackIssue,
];
const alternateTv = step('If a store search has no result', 'Send support the TV model and operating system to confirm your options. An external HDMI streaming device can provide access to the Android installer.');
const googlePermission = step('Allow Downloader to install the APK', 'On Google TV, open Settings → Apps → Security & Restrictions → Install unknown apps and enable Downloader. On some Android TV versions this is under Settings → Device Preferences → Security & Restrictions → Unknown sources. If the list differs, open the APK in Downloader and use Settings on the blocked-install prompt to allow that source.');
const googleTroubleshooting = [tvInstallIssue, updateIssue, loginIssue, playbackIssue];
const androidTroubleshooting = [updateIssue, loginIssue, playbackIssue];

export const installGuides: readonly InstallGuide[] = [
  {
    slug: 'fire-tv', title: 'Amazon Fire TV Stick & Cube', description: 'Fire OS streaming sticks, Fire TV Cube, and Fire OS televisions.', group: 'apk',
    checklist: 'Have your Fire TV remote, Wi-Fi, free storage, and your Kristal Streams streaming credentials. Check Settings → My Fire TV → About (or Device & Software → About). These steps apply to Fire OS models. Vega OS models such as Fire TV Stick 4K Select use a different app platform and cannot install this APK.',
    steps: [downloader, step('Show Developer Options if hidden', 'From Home, go to Settings → My Fire TV → About. Highlight your device name and press the center Select button seven times. Press Back once and open Developer Options. On some Fire TV televisions, start with Device & Software instead of My Fire TV.'), step('Allow Downloader to install apps', 'In Developer Options, open Install unknown apps and switch Downloader to On. Older Fire OS screens may show Apps from Unknown Sources instead. Leave ADB Debugging off.'), downloadTv, signIn, verifyTv],
    troubleshooting: [step('Developer Options still does not appear', 'Press Select on the device name inside About, then go back one screen. If the device uses Vega OS or its restrictions prevent this option, send support your model and system version.'), ...googleTroubleshooting],
  },
  {
    slug: 'onn-google-tv', title: 'onn. Google TV & Android TV boxes', description: 'onn. Full HD, 4K and 4K Pro models running Google TV or Android TV.', group: 'apk',
    checklist: 'Connect the onn. device to TV HDMI and power. Select its HDMI input, complete Google TV or Android TV setup and connect to Wi-Fi. Have the onn. remote and streaming credentials ready.',
    steps: [step('Open the onn. home screen', 'Press Home on the onn. remote. Confirm it opens the onn. launcher, and use that remote throughout setup.'), downloader, googlePermission, downloadTv, signIn, verifyTv],
    troubleshooting: [step('The TV shows “No signal”', 'Check the onn. power cable and HDMI connection, then use the TV remote’s Input or Source button to select the HDMI port connected to onn. Press Home on the onn. remote once its home screen appears.'), ...googleTroubleshooting],
  },
  {
    slug: 'android-google-tv', title: 'Google TV & Android TV', description: 'Compatible Sony, TCL, Hisense and Philips models, Chromecast with Google TV, Google TV Streamer, and NVIDIA SHIELD.', group: 'apk',
    checklist: 'Check Settings → System → About or Settings → Device Preferences → About for the operating system. Brand names alone are insufficient because manufacturers sell models with different systems. These steps require Google TV or Android TV.',
    steps: [step('Open the Android or Google TV launcher', 'Press Home on your device remote. On Google TV, open Apps or Search. On Android TV, open Apps and the Google Play Store if available.'), downloader, googlePermission, downloadTv, signIn, verifyTv],
    troubleshooting: googleTroubleshooting,
  },
  {
    slug: 'android-phone-tablet', title: 'Android phones & tablets', description: 'Samsung Galaxy, Google Pixel, Motorola, Celero and other Android phones or tablets.', group: 'apk',
    checklist: 'Have Wi-Fi, free storage, and your streaming login. If Kristal Streams is already installed and working, confirm the approved update with support and keep the existing installation and saved users.',
    steps: [mobileStart, step('Allow installation from your download app', 'If Android blocks the install, tap Settings in the prompt and switch on Allow from this source for Chrome or Files, whichever opened the APK. Tap Back to return. You can also search Android Settings for Install unknown apps.'), mobileInstall, signIn, verifyMobile],
    troubleshooting: [step('Samsung Auto Blocker or a work policy blocks installation', 'If Auto Blocker or an organization policy is blocking the installer, check with support or the device administrator before changing security settings. Send the exact warning and device model.'), ...androidTroubleshooting],
  },
  {
    slug: 'samsung-tv', title: 'Samsung Smart TV', description: 'Samsung televisions running Tizen, including many QLED and The Frame models.', group: 'other',
    checklist: 'Samsung Tizen TVs do not install Android APKs. Have your TV model and region ready if you need a compatible player.',
    steps: [
      step('Find your Samsung model', 'Press Home → Settings → All Settings → Support → About This TV. On older models, start at Settings → Support. Record the model code and software version.'),
      step('Search Samsung Apps', 'Press Home → Apps (or Media → Apps), then select the search icon. If support approved IPTV Smarters for your model, search for IPTV Smarters and compare the listing to the name supplied by support.'),
      step('Open the app and select a login method', 'Select Install and then Open if the approved listing is available. Follow the IPTV Smarters guide below for the exact fields and the first playback check. If the app is missing, skip to the HDMI steps.'),
      step('Switch to an external device when needed', 'Plug a supported streaming device into a numbered HDMI port and connect its power adapter. On the Samsung remote press Home → Connected Devices or Source, then select that HDMI number. Finish on the streaming device’s own remote.'),
    ],
    troubleshooting: [alternateTv],
  },
  {
    slug: 'lg-tv', title: 'LG Smart TV', description: 'LG televisions running webOS, including OLED and NanoCell models.', group: 'other',
    checklist: 'LG webOS TVs do not install Android APKs. Have your TV model and region ready if you need a compatible player.',
    steps: [
      step('Find your LG model and webOS version', 'Use the model label on the back of the TV, or open Settings → All Settings → Support and look for TV Information. The name and location may differ on older webOS models.'),
      step('Search Apps or LG Content Store', 'Press Home on the LG remote. Open Apps on newer models or LG Content Store on older models, then select the search icon. If support approved IPTV Smarters for your model, search for IPTV Smarters and compare the listing with the one support named.'),
      step('Install and set up the approved player', 'Select Install, then Launch or Open. Follow the IPTV Smarters guide below for the login screen and first channel test. If the app is missing from your store, use the HDMI option.'),
      step('Switch to an external device when needed', 'Connect the streaming device to power and a numbered HDMI port. Press Input on the LG remote, select the matching HDMI input, and use the streaming device remote for the remaining steps.'),
    ],
    troubleshooting: [alternateTv],
  },
  {
    slug: 'roku', title: 'Roku TV & Roku players', description: 'Roku TV, Roku Express, Roku Streaming Stick, and Roku Ultra.', group: 'other',
    checklist: 'Roku OS does not run Android APKs. An app must be available for Roku or you can use a supported device through HDMI.',
    steps: [step('Search the Roku Streaming Store', 'Press Home on the Roku remote. Open Search or Streaming Store and search for the exact Roku app named in your setup instructions, if one was provided.'), step('Add the app if available', 'Open the app’s listing, choose Add app or Add channel, and launch it from Home. Follow the setup instructions for that app.'), hdmi],
    troubleshooting: [alternateTv],
  },
  {
    slug: 'other-smart-tv', title: 'Other Smart TVs', description: 'VIDAA, Vizio, and TVs whose operating system is unclear.', group: 'other',
    checklist: 'Find your model number in Settings → About, System Information, or on the TV label. The operating system determines the setup path.',
    steps: [step('Identify your TV operating system', 'Press Home on the TV remote, then open Settings. Look under System, Support, About, or System Information for the model and operating system. If the menus only show a model number, look it up on the manufacturer’s support site. Open the matching device guide below.'), step('Check the built-in app store', 'If the TV uses VIDAA, Vizio’s platform, or another system, use its app store only for the exact player named in your setup instructions. If you have no player instructions for that system, contact support.'), hdmi],
    troubleshooting: [alternateTv],
  },
  {
    slug: 'iptv-smarters', title: 'IPTV Smarters player setup', description: 'Find the right Smarters app, enter your Xtream Codes or M3U details, and check playback.', group: 'other',
    store: { label: 'Smarters Player Lite on the App Store', url: 'https://apps.apple.com/us/app/smarters-player-lite/id1628995509' },
    checklist: preparePlayer + ' IPTV Smarters is a player. Use an approved version available on your device or open the Kristal Streams app on a compatible Android or Fire OS device.',
    steps: [
      step('Find the approved version in your device’s store', 'On Samsung, search from Home → Apps. On LG, search in Apps or LG Content Store. Availability varies, so match the listing to the one supplied by support. On iPhone, iPad, or Apple TV, search the App Store for Smarters Player Lite if your setup instructions approve it. On Google TV or Android TV, search through Apps or Google Play, or use the official Kristal Streams APK guide.'),
      step('Install, open, and get to the login screen', 'Choose Install, Get, or Open from the store. Review the player’s startup screens, select TV as the device type if offered, and choose Add User or Add Playlist.', 'The next screen shows login choices such as Xtream Codes or a playlist link. Some versions use slightly different labels.'),
      smartersLogin,
      step('Save and open your streaming account', 'Select Add User, Login, or Add Playlist, depending on the screen you used. Then select the name you just added.', 'Your account or playlist name appears, and selecting it opens the player menu.'),
      playerCheck,
    ],
    troubleshooting: smartersTroubleshooting,
  },
  {
    slug: 'tivimate', title: 'TiviMate player setup', description: 'Set up an approved third-party player on Google TV or Android TV.', group: 'other',
    store: { label: 'TiviMate on Google Play', url: 'https://play.google.com/store/apps/details?id=ar.tvplayer.tv' },
    checklist: preparePlayer + ' TiviMate is a separate Android TV player. Check that Kristal Streams support confirmed your service and login method for it.',
    steps: [
      step('Install TiviMate from Google Play', 'On the TV, open Apps or Google Play Store and search TiviMate IPTV Player. Verify the developer shown is Armobsoft FZE, then choose Install and Open.'),
      step('Add your playlist', 'Choose Add playlist. Select Xtream Codes when you have a server address, username, and password, or M3U playlist when support supplied a complete playlist URL. Enter the matching details, then select Next.'),
      step('Finish setup and open the guide', 'After the playlist processes, name it Kristal Streams and select Done. Open the channel guide and select a channel to test picture and sound.'),
    ],
    troubleshooting: smartersTroubleshooting,
  },
  {
    slug: 'iphone-ipad', title: 'iPhone & iPad', description: 'Website access and approved iOS or iPadOS playback options.', group: 'other',
    checklist: 'iOS and iPadOS do not install Android APKs. Use Safari for the website and the App Store for any player approved for your device.',
    steps: [browserAccount, step('Add a website shortcut if you want one', 'In Safari, open the site and tap Share → Add to Home Screen → Add. Depending on Safari’s layout, Share may be in the More menu. The icon opens the website.'), step('Install the approved player if supplied', 'Open App Store, tap Search, enter the exact iOS player name from your setup message, then tap Get and Open. Follow the credentials and steps for that player.'), browserPlayback],
    troubleshooting: [loginIssue],
  },
  {
    slug: 'apple-tv', title: 'Apple TV', description: 'Apple TV HD and Apple TV 4K running tvOS.', group: 'other',
    checklist: 'tvOS does not install Android APKs. Use a tvOS player only if your setup instructions identify one.',
    steps: [step('Find the approved tvOS app', 'Open the App Store on Apple TV, select Search, and enter the exact player name in your setup instructions. If it appears, select Get, then Open.'), step('Complete the player setup', 'Follow the player-specific directions supplied by support. For website account management, use a phone or computer browser.'), hdmi],
    troubleshooting: [alternateTv],
  },
  {
    slug: 'computer-setup', title: 'Windows, Mac & Chromebook', description: 'Website account access and platform-specific playback guidance.', group: 'other',
    checklist: 'The APK is intended for compatible Android devices. Windows and macOS do not install it natively. Chromebook app availability varies by model and administrator settings.',
    steps: [browserAccount, step('Check app availability on Chromebook', 'Open Settings → Apps and look for Google Play Store. If it is available and enabled, use the Play Store only for a player named in your setup instructions. Keep managed-device restrictions in place.'), browserPlayback],
    troubleshooting: [step('Website sign-in fails', 'Use Forgot your password? on the website sign-in page. If support requested a screenshot, hide passwords, credentials and payment details.')],
  },
  {
    slug: 'console-setup', title: 'Xbox & PlayStation', description: 'App-store and HDMI alternatives for game consoles.', group: 'other',
    checklist: 'Xbox and PlayStation do not install Android APKs. Only use a console app if explicitly supported in your setup instructions.',
    steps: [step('Check the console’s native app catalog', 'On Xbox, open Microsoft Store and use Search. On PlayStation 5, go to Media → All Apps. On PlayStation 4, look under TV & Video. Search for the exact console app named by support if you received one.'), step('Set up playback on the supported device', 'If your console app is unavailable, connect a supported streaming device to the TV’s HDMI port and switch to that input. Manage your Kristal Streams website account on a phone or computer.')],
    troubleshooting: [alternateTv],
  },
];

export const findInstallGuide = (slug?: string) => installGuides.find(guide => guide.slug === slug);
