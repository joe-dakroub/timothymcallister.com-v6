// Upload one file from a media field, and say what its key is.
//
// The old admin's `/api/upload`, with the same contract: a multipart body with
// `file` and `folder`, a JSON answer with `key` and `url`, and a 415 for a type
// the bucket will not take. A media field's "Upload file" link and a file
// dropped on the field both come here; the media library's own upload is a form
// post to `/media`, which answers with a page rather than a key.

import { UnsupportedType, upload } from '../../lib/media.js';

/** @param {{ request: Request }} ctx */
export const POST = async ({ request }) => {
  const form = await request.formData();
  const file = form.get('file');
  const folder = String(form.get('folder') ?? '').trim() || 'uploads';

  if (!(file instanceof File) || !file.size) return Response.json({ error: 'No file was sent.' }, { status: 400 });

  try {
    return Response.json(await upload(file, folder));
  } catch (err) {
    if (err instanceof UnsupportedType) return Response.json({ error: err.message }, { status: 415 });
    throw err;
  }
};
