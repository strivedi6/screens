# Signage: digital screen management

- `index.html`  Admin (installable on phone and computer)
- `screen.html` Screen player (open on each display)

## Try it now (demo mode)
Serve the folder (`python3 -m http.server 8000`) and open http://localhost:8000.
Open `screen.html` in a second tab. Demo content stays in that one browser.

## Go live (about 15 minutes)

### 1. Supabase (database, files, instant updates)
1. Create a project at supabase.com.
2. Open `setup.sql`, replace `you@example.com` with your email, paste it all into SQL Editor, Run.
3. Authentication → Users → Add user: same email, your password, tick Auto Confirm.
4. Authentication → Sign In / Providers: turn off "Allow new users to sign up".
5. Project Settings → API: copy the Project URL and the publishable (anon) key into `config.js`.
   Never put the secret / service_role key in this folder.

### 2. GitHub Pages (the web link)
Upload everything in this folder to a repository, then Settings → Pages → Deploy from branch → main / root.

- Admin:  `https://<user>.github.io/<repo>/`
- Screen: `https://<user>.github.io/<repo>/screen.html`

### 3. Phone
iPhone: open the admin in Safari → Share → Add to Home Screen. Android: Chrome → ⋮ → Install app.

### 4. Displays
Open the screen link and tap the screen name. It goes full screen and remembers the choice.
Move the mouse or tap to get Full Screen / Change Screen.

For unattended kiosks use `screen.html?screen=Lobby%20TV` as the start page. Browsers only allow
full screen and video sound after a tap, so set the kiosk app or browser to start full screen
with autoplay allowed. Turn off the display's sleep timer.

## Files to upload
- Photos: JPG, PNG or WebP. 1920×1080 (horizontal) or 1080×1920 (vertical).
- Videos: MP4 (H.264). Max 50 MB each.

## Free plan limits (checked Dec 2026, supabase.com/pricing)
- 1 GB file storage, 50 MB per file, 5 GB egress (+5 GB cached) a month.
- Projects pause after a week of inactivity.
- Screens save their files locally, so a looping video is not downloaded again each time.

## Good to know
- Anyone with the screen link can view screens and their content. Only your login can change them.
- Schedules use the display's own clock, so check its time zone.
- To add another admin: `insert into public.admins values ('name@company.com');` and add that user.
