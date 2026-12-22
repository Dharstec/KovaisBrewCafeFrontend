# Kovais Brew POS desktop

The Windows and Mac apps bundle the same Angular production files as the website. The desktop window loads from local files. Sign-in, menus, reports and saving bills use the existing café API and require internet access. The packaged app has its own login, shop, appearance and printer settings.

## Getting started

Version 1.0.3 needs the matching Super Admin update on the server.
Sign in as Super Admin to open **Cafés** or **My account**. Use **Cafés → Outlets** to add or
disable an outlet, edit receipt details, or open **Users** and assign its
administrator. Each outlet admin can add and manage staff in their own
outlet through **Outlet staff**. Disabled outlets keep their records.
Use a separate outlet account for billing, sales reports and printer settings.

## Set up a till

1. On the Dell, run the Windows x64 installer and open **Kovais Brew POS** from Start. The older Chrome shortcut opens the website.
2. Sign in with your café account and check the shop name. In the account menu, choose **Navigation** or **Appearance**. Use the button next to the page title to collapse the sidebar.
3. With the installed AT POS printer powered on over USB, select **Settings → Printer → Use AT POS USB**. This saves one copy on 58 mm paper with zero additional feed. Setup and the on-screen preview use no paper.
4. If more than one queue matches, choose **Direct printing → USB printer** and pick the right Windows printer. Save the change. If a job fails, check the Windows queue and Completed before reprinting.
5. Use **Hold** to save an order and **Pending → Open** to resume it. Wait for confirmation before closing the app or changing shops. Closing and discarding an unsaved order removes the cart.

Direct Windows USB uses the bundled spooler script. The Chrome print dialog and separate web printer helper are unnecessary for this mode. A manual tear bar still needs clearance. If the footer stays inside the printer, increase the extra feed one line at a time in Printer settings.

On Apple silicon, open the Mac app from the extracted ZIP. Use the system print dialog or configure the optional Print Bridge. For network printing, run the bridge locally on port 9123 and add `kbc://app` to its allowed origins. The browser app has separate settings and can still use the Windows kit.

## Build and check

Run these commands from the frontend repository root. Desktop dependencies are separate from the web build.

```sh
npm ci --legacy-peer-deps
npm --prefix desktop ci
npm run build
npm test -- --watch=false --browsers=ChromeHeadless --progress=false
npm --prefix desktop test
node --test tools/windows-usb/*.test.js
npm --prefix desktop start
```

After closing the preview, run `npm --prefix desktop run dist:win` for the Windows x64 installer or `npm --prefix desktop run dist:mac` on macOS for an arm64 ZIP. Artifacts go into `desktop/dist`. Rebuild the frontend before packaging any changes. The app uses the bundled production UI and updates through a new installer or Mac package.

`prepare.cjs` uses the raw print script from the checked-in Windows kit. The script is placed in Windows resources outside the application archive. The renderer is isolated from Node. It can request a printer list or submit a bounded receipt to an installed queue. The app never silently retries a rejected print. The printer tests use simulated Windows responses.

The default local packages have no verified Windows publisher or Apple notarization. Use your own signing identities and notarization for distribution. The desktop build does not publish releases automatically.

## Web deployment

Deploy the entire production browser directory, including `manifest.webmanifest`, `ngsw.json`, `ngsw-worker.js`, icons and all versioned files. Serve static assets before the single-page fallback and allow the app to check for updated manifests. Install from the sign-in page or account menu when the browser offers installation. The service worker caches the app interface, fonts and illustrations. It does not cache API responses, queue payments offline or cache printer responses.
