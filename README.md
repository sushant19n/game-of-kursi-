# 👑 Game of Kursi: Singhasan Showdown

A desi fantasy 1v1 arena fighting game that runs in your browser — and now as a
standalone Windows app too.

> *"Bhaiyon, sena ghar chhodo, 1v1 aao!"*

| Play in browser | Download APK (Android) | Download for Windows |
|---|---|---|
| [▶ Play Now](https://sushant19n.github.io/game-of-kursi-/) | [📲 Game-of-Kursi.apk](https://github.com/sushant19n/game-of-kursi-/releases/latest/download/Game-of-Kursi.apk) | [⬇ Game of Kursi v1.0.0](https://github.com/sushant19n/game-of-kursi-/releases/latest/download/Game-of-Kursi.exe) |

Prefer a dedicated page? **[⬇ Download page](https://sushant19n.github.io/game-of-kursi-/download.html)**

![Phone gameplay](docs/screenshot-phone.png)

<sub>Live fight on a phone in landscape — the on-screen pad is compact and transparent, so it never blocks the arena.</sub>

---

## ✨ Features

- **Story Mode:** 5-chapter meme campaign with dialogue, a branching choice and two endings
- **Quick Fight:** play against the CPU on Sasta, Desi or Khatarnak difficulty
- **2-Player Local:** fight a friend on the same keyboard
- **6 fighters**, each with their own stats, signature special and a meme ultimate
- **4 procedural arenas** — every pixel is drawn in canvas, there are no image assets
- **Moves:** 3-hit combos, block with a parry window, guard-breaking heavy smash, special attacks, Super Power and Ultimate Shakti
- **Raven Parcel pickups** — desi wine, kadak chai, mini kursi and a wildfire bomb
- **Arena hazards** — dragon breath and ice storms with a warning countdown
- **Explosive barrels** that can chain off your own projectiles
- **Touch controls** for mobile that scale with the play area and stay transparent
- **Phone Controller** — your phone becomes the gamepad over Wi-Fi
- **Fits any screen** — the game keeps a fixed 16:9 stage and scales it to the
  phone, so no menu or HUD is ever cropped or blown up
- **Built for low-end phones** — cached arena backdrop, resolution budget and an
  automatic light-renderer mode when a device cannot keep up
- **Installable web app (PWA)** — open the site once, tap **Install Game** and it
  lives on your phone home screen with a proper icon, launches fullscreen in
  landscape and keeps working with no internet
- **Android APK** — the same game as an installable app file

## 👑 The roster

| Fighter | Title | Signature move | Meme ultimate |
|---|---|---|---|
| 🐺 Jon Snow *(Barf Kumar)* | King in the North | Ghost Direwolf Dash | **GADDARI KARBE?!** |
| 🐉 Daenerys *(Aagwali Rani)* | Mother of Dragons | Dracarys Fireball | **AAG LAGA DI!** |
| 🍷 Tyrion *(Chhota Mantri)* | Hand of the King | Bouncing Wildfire Bomb | **SYSTUMM PAAD DENGE!** |
| 🗡️ Arya Stark *(Chupke Rani)* | No One • Faceless Assassin | Faceless Shadow Step | **KHATAM! TATA! BYE-BYE!** |
| 🪨 The Mountain *(Pahad Pehalwan)* | Kingsguard Juggernaut | Earthquake Stomp | **PEHLI FURSAT MEIN NIKAL!** |
| ❄️ The Night King *(Thand Baba)* | Lord of White Walkers | Crystal Ice Spear | **MOYE MOYE!** |

## 🏟️ Arenas

Lal Mahal Singhasan Hall (embers) · Barfpur Sacred Jungle (snow) ·
Tandoor Pahaad Arena (fire) · Thand Border Ice Wall (blizzard)

## ⌨️ Controls

| Action | Player 1 | Player 2 |
|---|---|---|
| Move | `A` / `D` | `←` / `→` |
| Dash | Double-tap move | Double-tap move |
| Jump / Double jump | `W` | `↑` |
| Block | `S` | `↓` |
| Light attack | `F` | `J` |
| Heavy smash | `G` | `K` |
| Special move | `H` | `L` |
| Super Power | `E` | `O` |
| Ultimate Shakti (100% meter) | `Space` / `U` | `Enter` / `I` |
| Taunt | `T` | `M` |

**Tips**

- Tap light attack 3 times for a combo.
- Heavy smash breaks a block.
- Tap block just as a hit lands to **parry** — it reflects the attacker and fills your meter.
- On mobile, play in landscape mode.

---

## 💻 Run locally

The game itself has **zero runtime dependencies** — a tiny Node server is all it needs.

```bash
npm start          # -> http://localhost:8765
```

### Build the standalone Windows executable

```bash
npm run build:exe  # -> dist/Game-of-Kursi.exe
```

One self-contained `.exe` with the whole game embedded (Node SEA + postject).
Double-click it and the game starts in your browser; close the console window to quit.

### Build for Android

```bash
npm run cap:sync   # rebuilds www/ and syncs into the Capacitor project
npx cap open android
```

To build the installable APK from the command line (needs a JDK 17 and the
Android SDK with platform 35 + build-tools 35.0.0):

```bash
cd android
echo "sdk.dir=C:\\path\\to\\Android\\Sdk" > local.properties
./gradlew assembleDebug assembleRelease
```

- debug APK → `android/app/build/outputs/apk/debug/app-debug.apk`
- release APK → `android/app/build/outputs/apk/release/app-release.apk`

The release build is signed with `android/game-of-kursi-release.jks` (paired with
`android/keystore.properties`). Both files are git-ignored, so keep a private
copy — the same keystore is needed for every future update of the app.

See **[PLAY_STORE_GUIDE.md](PLAY_STORE_GUIDE.md)** for the full publishing walkthrough.

## ⬆️ Auto-push to GitHub

Every commit on `main` is pushed to GitHub automatically, and GitHub Pages
rebuilds from `main`, so the live site updates with the push.

The hook lives in [`.githooks/post-commit`](.githooks/post-commit). It is
activated per clone with:

```bash
git config core.hooksPath .githooks
```

It only pushes the `main` branch, only when the working tree is clean, and it
never blocks a commit - if the push fails it prints a warning and the commit
stays local until you push it by hand.

## 📁 Project structure

```
index.html            canvas + all DOM overlays (HUD, menus, story, results)
download.html         download page for the Windows build
controller.html       the phone-as-gamepad page
js/data.js            roster, arenas, story chapters, meme callouts, taunts
js/audio.js           SoundFX - all SFX and BGM synthesised with WebAudio
js/renderer.js        GameRenderer - procedural canvas art for arenas and fighters
js/engine.js          CombatEngine - physics, combat, AI, rounds, hazards
js/main.js            UI controller - menus, select screen, story flow, touch pad
js/controller.js      phone-controller input client
sw.js                 service worker - offline play + installable web app
server.js             static server + hand-rolled RFC 6455 WebSocket relay
scripts/              web bundle builder, .exe builder, SEA launcher
android/              Capacitor Android project
docs/                 screenshots used in this README
```

## 🛠️ Built with

Plain HTML5 Canvas, CSS and JavaScript — no engine, no framework, no runtime
dependencies. All audio is synthesised with the WebAudio API and all art is drawn
procedurally on a 1280×720 canvas, so the game stays fully offline.

> **Note:** The Phone Controller feature needs the local server, so it does not work on
> the GitHub Pages build. Run `npm start` for that.

## 👤 Author

**Sushant Yadav** ([@sushant19n](https://github.com/sushant19n))

If you enjoy the game, give it a ⭐