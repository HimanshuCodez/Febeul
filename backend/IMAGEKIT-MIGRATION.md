# ImageKit setup and media migration

The backend uploads product galleries, CMS images/GIFs/videos, gift wraps, reviews,
support attachments and return/refund/exchange evidence to ImageKit. Browser API
routes and their response shapes stay the same. No frontend ImageKit keys are needed.

## Configure the account

1. Create an ImageKit account. Confirm with ImageKit support that the actual lingerie
   catalogue photos and videos are permitted before transferring the catalogue.
2. In Developer options / API keys, obtain a private key with read/write permissions.
3. Copy the delivery URL from URL endpoints, such as `https://ik.imagekit.io/your_id`.
4. Set these **backend-only** variables in `backend/.env` and in Render Environment:

   ```env
   IMAGEKIT_PRIVATE_KEY=your_private_key
   IMAGEKIT_URL_ENDPOINT=https://ik.imagekit.io/your_id
   ```

   Keep the private key out of git, chat, Vercel and all `VITE_*` variables. A public
   key is unnecessary because uploads go through the authenticated backend.
5. Deploy the backend. Deploy admin too for the ImageKit usage panel. Cloudinary
   credentials are no longer used and can be removed from the backend environment.

## Verify uploads

From `backend/`, run `npm run media:check`. This uploads a generated tiny PNG,
checks HTTPS image delivery, and deletes the test asset. It does not modify product
records. Test an actual product image and carousel video through admin afterward.

ImageKit plan limits still apply. The website accepts CMS GIFs up to 50 MB, but an
ImageKit plan with a lower image-upload limit will reject those files with a clear
message. GIF uploads retain the original bytes and animation.

## Transfer existing media

From `backend/`:

```sh
npm run media:migrate
npm run media:migrate -- --apply
```

The first command inventories media without uploading or changing records. It does
not require ImageKit credentials. The second imports each distinct Cloudinary URL
into ImageKit and updates matching references in products, CMS, gift wraps, orders,
reviews, tickets, exchange evidence and other application content. Embedded media
URLs in descriptions are included. Dates, stock, financial values and order statuses
are untouched; the native driver bypasses model hooks and index creation.

Each successful transfer stores ImageKit's file ID and source URL in `mediaassets`.
Repeating the migration reuses transferred assets. Records are changed only after
the upload succeeds. Original values and the outcome of every guarded update are
written to an ignored `.security-build/imagekit-migration-*.json` journal before
database changes. Concurrent edits cause that document's update to be skipped;
rerun to process it safely. Keep the journal until the catalogue has been verified.

If the terminated Cloudinary account no longer serves a file, that URL stays intact
and the failure appears in the journal. Recover the original file from a backup or
Cloudinary support and replace it through admin; changing providers cannot recover
deleted or inaccessible originals. Existing emailed invoices and browser-local drafts
cannot be rewritten by a database migration.

Product images removed from a gallery are retained in storage because historical
orders can still reference them. Unused gift wrap deletion uses the stored ImageKit file ID;
gift wrap images referenced by historical orders are retained as well.
Legacy/external URLs never cause a delete in the new ImageKit account.

The admin usage panel uses ImageKit's account-usage API. Standard read/write keys
may not grant that API permission. If unavailable, the panel directs the admin to
the ImageKit dashboard; uploads still work with a standard read/write key.
