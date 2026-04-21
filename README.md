# 🎓 School Survivors

A **Vampire Survivors-style rogue-like** game that runs entirely from your Chrome DevTools console. You play as a **student** fighting off endless hordes of **teachers**, with **Principal** mini-bosses and **Superintendent** big bosses!

## 🎮 How to Play

1. Open **Google Chrome**
2. Navigate to `about:blank` (or any webpage)
3. Press **F12** to open DevTools → click the **Console** tab
4. Open `game.js`, **Select All** (`Ctrl+A`), **Copy** (`Ctrl+C`)
5. **Paste** into the Console (`Ctrl+V`) and press **Enter**
6. The game takes over the screen — press **SPACE** or **ENTER** to start!

> **Tip:** You can also use DevTools **Sources → Snippets** — create a new snippet, paste the code, and press `Ctrl+Enter` to run it.

## 🕹️ Controls

| Action | Keys |
|--------|------|
| Move | `W` `A` `S` `D` or Arrow Keys |
| Select Upgrade | `1` `2` `3` or Mouse Click |
| Pause | `ESC` |
| Navigate Shop | `↑` `↓` + `ENTER` to buy |
| Back from Shop | `ESC` |

**All weapons fire automatically!** Your only job is to move, survive, and choose upgrades.

## ⚔️ Weapons (6 Types)

| Weapon | Type | Description |
|--------|------|-------------|
| ✏️ **Pencil Throw** | Directional | Throws sharp pencils in your facing direction. Upgrades: +projectiles, +pierce |
| 📕 **Textbook Slam** | AoE Burst | Slams textbooks around you, damaging all nearby enemies. Upgrades: +area, +damage |
| ✈️ **Paper Airplane** | Homing | Launches homing paper airplanes that seek the nearest enemy. Upgrades: +planes |
| 🔴 **Rubber Band Snap** | Radial | Fires rubber bands in 4/6/8/10/12 directions. Upgrades: +directions, +pierce |
| 🛡️ **Hall Pass Shield** | Orbiting | Creates orbiting hall passes that damage enemies on contact. Upgrades: +shields |
| 🍽️ **Cafeteria Tray** | Boomerang | Throws trays that fly out and return. Upgrades: +trays, +damage |

## 👨‍🏫 Enemy Types (6 Teachers + 2 Bosses)

| Enemy | Behavior | Danger Level |
|-------|----------|--------------|
| **Math Teacher** | Steady chase, glasses + ruler | ⭐ |
| **English Teacher** | Slightly faster, carries a book | ⭐ |
| **Substitute Teacher** | Erratic zigzag movement, fast | ⭐ |
| **Gym Teacher** | Fast charger, red shorts + whistle | ⭐⭐ |
| **Science Teacher** | Stops at range and throws beakers | ⭐⭐⭐ |
| **Art Teacher** | Leaves paint trail hazard zones | ⭐⭐⭐ |
| **🏫 The Principal** | Mini-boss. Charges at you and summons teacher waves | ⭐⭐⭐⭐ |
| **🎩 The Superintendent** | Big boss. 3-phase fight with spiral projectiles & budget cut zones | ⭐⭐⭐⭐⭐ |

## 📈 Passive Items (6 Types)

- ⚡ **Energy Drink** — Move speed boost
- 🎒 **Extra Backpack** — Increased pickup range
- 📝 **Study Notes** — XP gain multiplier
- 🍱 **Lunch Box** — Max HP + HP regeneration
- 🔢 **Calculator** — Damage multiplier
- 📋 **Detention Slip** — Area of Effect increase

## 💰 Meta-Progression

- **Gold coins** drop from enemies and persist between runs (saved to `localStorage`)
- Visit the **Upgrade Shop** from the main menu to buy permanent stat boosts:
  - Max HP, Move Speed, Damage, Pickup Range, XP Gain, Armor, HP Regen
- Each stat has multiple upgrade tiers with increasing costs

## 🔊 Audio

All sound effects are procedurally generated using the **Web Audio API** — no external files needed!

## 🗺️ Features

- Infinite scrolling map with school-floor tile pattern
- Minimap showing enemy and boss positions
- Screen shake on hits and boss events
- Particle effects and floating damage numbers
- Boss health bars
- Weapon cooldown indicators
- 8-directional movement with camera lead-ahead
- i-frame invulnerability with visual blink feedback
- Art Teacher paint trails and Superintendent budget-cut slow zones
- Wave-based escalating difficulty up to 20+ minutes
- Bosses spawn at 3, 5, 7, 10, 11, 13, 15, 17, and 20 minutes

## 🏗️ Technical Details

- **Zero dependencies** — entirely self-contained JavaScript
- **~900 lines** of code in a single IIFE (Immediately Invoked Function Expression)
- All rendering via HTML5 Canvas 2D API
- All audio via Web Audio API oscillators
- Persistence via `localStorage` (key: `schoolSurvivors`)
- Designed for Chrome but works in any modern browser console
