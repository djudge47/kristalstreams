import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import VideoPlayer from '../components/VideoPlayer';
import { supabase } from '../lib/supabase';
import { demoVideoSizeLimit, getDemoVideoUrl, readDemoVideo, replaceDemoVideo } from '../lib/website-demo-video';

// Deliberate opt-in sample only. Never used as a provider/content fallback.
const sampleVideo = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

export default function PlayerDemo() {
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState<string | null | undefined>(undefined);
  const [admin, setAdmin] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const saving = useRef(false);

  useEffect(() => {
    let active = true;
    let version = 0;
    const checkAdmin = async () => {
      const check = ++version;
      try {
        const { data: { user }, error } = await supabase.auth.getUser();
        if (active && check === version) setAdmin(!error && !!user?.email_confirmed_at &&
          !user.is_anonymous && user.email?.toLowerCase() === 'djudge47@gmail.com');
      } catch {
        if (active && check === version) setAdmin(false);
      }
    };
    void checkAdmin();
    void readDemoVideo().then(result => { if (active) setPath(result); }).catch(() => {});
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      version++;
      setAdmin(false);
      queueMicrotask(() => { if (active) void checkAdmin(); });
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const submitVideo = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!admin || saving.current || !file || path === undefined) return;
    setError('');
    setStatus('');
    if (!/\.mp4$/i.test(file.name) || (file.type && file.type !== 'video/mp4')) {
      setError('Choose an MP4 video.');
      return;
    }
    if (file.size === 0 || file.size > demoVideoSizeLimit) {
      setError('Choose a non-empty MP4 video no larger than 25 MB.');
      return;
    }
    saving.current = true;
    setBusy(true);
    try {
      const result = await replaceDemoVideo(file, path);
      setPath(result.path);
      setFile(null);
      setUploadOpen(false);
      setStatus(result.cleanupPending ? 'Video published. The previous upload could not be removed.' : 'Video published.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The video could not be saved.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const title = path ? 'Kristal Streams · Demo Video' : 'Big Buck Bunny · Sample Video';
  const source = path ? getDemoVideoUrl(path) : sampleVideo;
  return (
    <div className="min-h-screen bg-dark-300 py-32">
      <div className="container mx-auto max-w-5xl px-4">
        <p className="mb-3 text-sm font-semibold uppercase tracking-wide text-primary">Sample Video Only</p>
        <h1 className="mb-4 text-3xl font-bold text-white sm:text-4xl">Website Player Demo</h1>
        <p className="mb-6 max-w-3xl text-gray-300">{path ? 'Try the website player with the Kristal Streams demo video.' : 'Try the website player with Big Buck Bunny, a public test video.'} This demonstration does not confirm streaming access, a subscription or the availability of any catalog title.</p>
        {admin && path !== undefined && (
          <section aria-label="Demo video administration" className="mb-6 rounded-xl border border-gray-700 bg-dark-100 p-4">
            <button type="button" aria-expanded={uploadOpen} onClick={() => setUploadOpen(value => !value)} disabled={busy}
              className="min-h-11 rounded-lg border border-gray-600 px-4 font-semibold text-white hover:border-primary">
              {path ? 'Replace Video' : 'Upload or Replace Video'}
            </button>
            {uploadOpen && (
              <form onSubmit={submitVideo} className="mt-4 space-y-3">
                <p id="demo-video-upload-help" className="text-sm text-gray-300">Choose an MP4 up to 25 MB. Publishing replaces the video shown to visitors on this page.</p>
                <label htmlFor="demo-video-file" className="block text-sm font-medium text-white">Video file</label>
                <input id="demo-video-file" type="file" accept=".mp4,video/mp4" aria-describedby="demo-video-upload-help" disabled={busy}
                  onChange={event => { setFile(event.target.files?.[0] ?? null); setError(''); }} className="block max-w-full text-sm text-gray-200" />
                <button type="submit" disabled={!file || busy} className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white disabled:opacity-50">
                  {busy ? 'Uploading…' : 'Publish Demo Video'}
                </button>
              </form>
            )}
            {status && <p role="status" className="mt-3 text-sm text-emerald-300">{status}</p>}
            {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
          </section>
        )}
        {open ? (
          <section aria-labelledby="sample-player-heading" className="rounded-xl border border-gray-700 bg-dark-100 p-3 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-4"><h2 id="sample-player-heading" className="font-semibold text-white">{title}</h2><button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-gray-600 px-4 py-2 text-sm font-semibold text-white hover:border-primary">Close Sample Player</button></div>
            <VideoPlayer key={source} src={source} title={title} autoplay={true} immersive={false} />
            <p className="mt-4 text-sm text-gray-400">Your website playback preferences apply. If autoplay is off or blocked, use the play control.</p>
          </section>
        ) : <button type="button" onClick={() => setOpen(true)} className="mb-5 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 font-semibold text-white hover:bg-red-700"><Play size={18} aria-hidden="true" />Open Sample Player</button>}
        {!path && <p className="mt-5 text-xs leading-relaxed text-gray-400">Big Buck Bunny © 2008, Blender Foundation / <a href="https://www.bigbuckbunny.org/" className="underline">bigbuckbunny.org</a>. <a href="https://creativecommons.org/licenses/by/3.0/" className="underline">CC BY 3.0</a>. HLS test stream hosted by <a href="https://test-streams.mux.dev/" className="underline">Mux</a>.</p>}
        <nav aria-label="Player demo navigation" className="mt-8 flex flex-wrap gap-5 text-sm"><Link to="/support/getting-started" className="text-primary underline">Streaming Setup</Link><Link to="/client/settings" className="text-primary underline">Website Playback Preferences</Link><Link to="/support/streaming" className="text-primary underline">Playback Help</Link><Link to="/" className="text-gray-300 underline">Back to Home</Link></nav>
      </div>
    </div>
  );
}
