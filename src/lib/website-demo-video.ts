import { supabase } from './supabase';

export const demoVideoBucket = 'website-demo-video';
export const demoVideoSizeLimit = 25 * 1024 * 1024;
export const demoVideoPath = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.mp4$/;

export async function readDemoVideo() {
  const { data, error } = await supabase.from('website_demo_video').select('object_path').eq('id', 1).single();
  if (error || !data) throw new Error('Demo settings could not be loaded.');
  const path: unknown = data.object_path;
  if (path !== null && (typeof path !== 'string' || !demoVideoPath.test(path))) throw new Error('Demo settings are invalid.');
  return path as string | null;
}

export function getDemoVideoUrl(path: string) {
  return supabase.storage.from(demoVideoBucket).getPublicUrl(path).data.publicUrl;
}

export async function replaceDemoVideo(file: File, previousPath: string | null) {
  const path = crypto.randomUUID() + '.mp4';
  const bucket = supabase.storage.from(demoVideoBucket);
  const upload = await bucket.upload(path, file, { contentType: 'video/mp4', cacheControl: '3600', upsert: false });
  if (upload.error) throw new Error('Upload failed. The current video is still available. Try again.');

  const update = supabase.from('website_demo_video').update({ object_path: path }).eq('id', 1);
  const match = previousPath === null ? update.is('object_path', null) : update.eq('object_path', previousPath);
  const result = await match.select('object_path').maybeSingle();
  if (result.data?.object_path !== path) {
    const current = await readDemoVideo().catch(() => undefined);
    if (current !== path) {
      if (current !== undefined) await bucket.remove([path]).catch(() => {});
      throw new Error('Could not confirm the replacement. Refresh the page before trying again.');
    }
  }
  if (previousPath) {
    const cleanup = await bucket.remove([previousPath]).catch(() => null);
    return { path, cleanupPending: !cleanup || Boolean(cleanup.error) };
  }
  return { path, cleanupPending: false };
}
