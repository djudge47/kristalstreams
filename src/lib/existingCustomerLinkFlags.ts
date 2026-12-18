// Browser visibility is not authorization. The server and database both gate linking.
export const existingLinkPreview=import.meta.env.VITE_KS_EXISTING_LINK_PREVIEW==='1';
export const existingLinkLive=import.meta.env.VITE_KS_EXISTING_LINK_UI==='1'&&!existingLinkPreview;
export const existingLinkAvailable=existingLinkPreview||existingLinkLive;
