![](https://img.shields.io/badge/Foundry-v14-informational) ![Latest Release Download Count](https://img.shields.io/github/downloads/IainFielding/dicetray/latest/module.zip?label=Downloads) <br> <!--- [![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/M4M01JLMYA) -->
<!--- ![Latest Release Download Count](https://img.shields.io/github/downloads/IainFielding/dicetray/latest/module.zip) -->
<!--- ![Forge Installs](https://img.shields.io/badge/dynamic/json?label=Forge%20Installs&query=package.installs&suffix=%25&url=https%3A%2F%2Fforge-vtt.com%2Fapi%2Fbazaar%2Fpackage%2Fsogrom-dicetray&colorB=4aa94a) -->

# Dice Tray by Sogrom

I created this Foundry module because the existing dice-tray module wasn't working on V14 of Foundry, and the other alternative is a much larger module which does multiple things. I just wanted to make a simple dice roller. The original dice-calculator module was the inspiration for this module. The goal of this module is to add a dice tray to the chat sidebar for quickly building and rolling dice with support for modifiers.

<img src="assets/docs/hero.webp" alt="Foundry with the Dice Tray under the chat bar and popped out over the scene, both holding a d20 at advantage plus 5 with an 80% chance of beating DC 15" width="1000">


## Features

- Build dice pools by clicking dice buttons directly in the Dice Tray; the pool appears in the chat bar as a `/r` command you can edit before rolling
- All the standard dice, D4 to D100, with dice and roll modes to suit your game system (D&D 5e, Pathfinder 2e, Daggerheart, Savage Worlds and more)
- Keep highest / lowest, advantage and disadvantage, and a flat modifier
- Live odds: the average, the range, and your chance of beating a DC (off by default)
- A GM editor for the tray's dice: add rows, extra dice (D2–D30), Fate or exploding dice, chat commands, custom images and colours, and drawers to tuck rarely used dice away
- Drag a die onto the canvas to roll it, or onto the hotbar to keep it as a macro
- A pop-out tray you can put anywhere on screen
- Roll statistics: who's rolling hot and who's cursed
- Keyboard shortcuts, dark and light themes, and an API for other modules and macros
- Toggle the tray on/off with a D20 button
- Works in the sidebar, the notifications area and popped-out chat windows

## How to Use

### Adding and Removing Dice
<img src="assets/docs/dice-buttons.webp" alt="The tray with four D6, two D8, one D20 and a +3 modifier in the pool" width="303">

- **Left-click** any dice button (D4–D100) to add that die to the pool. A badge appears on the button showing how many of that die are added.
- **Right-click** a dice button to remove one die of that type from the pool. In the module settings you can change **Right-click on a die** to *Roll one immediately* instead, which rolls a single die of that type without touching the pool you're building.

### Configuring the Dice (GM)

In the module settings, **Dice Layout → Configure Dice** opens an editor for the buttons every player's tray shows.

<img src="assets/docs/configure-dice.webp" alt="The Dice Tray Layout editor, with the D100 in the D10's drawer and a second row of extra dice" width="660">

- **Add Standard Dice Row** / **Add Extra Dice Row** add a ready-made row: D4–D100, or D2, D3, D5, D7, D14, D16, D24 and D30.
- **Add Row** starts an empty row, and **+** adds a button to it.
- Click a button to edit it, drag it to move it within or between rows, and right-click it (or use its **×**) to remove it.
- **Drop a button on the middle of another** to put it in that button's **drawer**. In the tray, a small orange corner marks a button with a drawer: click it as usual, or press and hold it (or press the up arrow on it) to open its drawer of extra dice. Keep rarely used dice out of the way, such as the D100 inside the D10.

  <img src="assets/docs/drawer.webp" alt="The D10's drawer open above it, holding the D100" width="312">
- **Reset to Default** goes back to the standard dice.

Each button has:

| Field | What it does |
|-------|--------------|
| **Formula** | What one click adds: a die (`d6`), several (`4dF` for Fate dice), or a die with modifiers (`d6x` explodes, `d10r1` rerolls 1s). A chat command starting with `/` runs straight away instead. |
| **Label** | Text shown when the button has no image. |
| **Image** | Your own image; standard dice use the built-in icons. |
| **Tooltip** | Hover text. |
| **Colour** | Tints the image, or colours the label. |

Nothing changes for players until you click **Save**.

### Dragging Dice

- **Drag a die onto the canvas** to roll it there and then. If you've added that die to the pool, its whole group rolls (with its keep modifier and roll mode) and those dice leave the pool; otherwise one click's worth is rolled. The flat modifier, and a mode that adds a die (such as Daggerheart's advantage), go with the group only when it's the whole pool; otherwise they stay for the rest of the roll.
- **Drag a die onto the macro hotbar** to keep that roll as a macro you can click any time.

### Roll Modifiers
<img src="assets/docs/roll-modifiers.webp" alt="The tray with four D6, keeping the highest three, plus 2" width="303">

Two kinds of button change how the dice roll, and they work together.

**Keep highest / lowest** apply to the die you added most recently. Click **KH** to keep that die's highest result, again to keep the highest two, and so on; right-click to lower it. **KL** does the same for the lowest. A small KH or KL mark on the die shows which dice it applies to.

**Roll modes** apply to the whole roll. Click one to turn it on, and again to turn it off. Which modes you see depends on the game system:

| Button | Effect |
|--------|--------|
| **ADV** / **DIS** | Advantage and disadvantage: each group of dice rolls twice and the better (or worse) set counts. D&D 5e uses the system's own advantage, so its chat cards recognise it. |
| **FOR** / **MIS** | Pathfinder 2e's fortune and misfortune, which work the same way. |
| **ADV** / **DIS** in Daggerheart, **BOON** / **BANE** in Shadow of the Demon Lord | Add or take away a d6. |
| **WILD** | Savage Worlds: rolls the Wild Die alongside and keeps the higher. |

Some systems, such as Fate and Dungeon Crawl Classics, have no roll modes.

### Odds

As you build a roll, a line under the buttons shows its **average** and its **lowest–highest** total. Type a number into the **DC** box to see your chance of rolling at least that, coloured green, amber or red.

<img src="assets/docs/odds.webp" alt="8d6 + 4: average 32.0, range 12 to 52, and a 38% chance of reaching 34" width="303">

- Advantage, keep highest/lowest, exploding dice, Fate dice, the modifier and each system's own modes are all taken into account.
- The numbers are exact — big pools, kept dice and exploding dice included — and are worked out in a few milliseconds at most. Only the very largest pools, which would take too long to work out, are estimated, and marked with **≈**.
- Press **Enter** in the DC box to roll. The line is off by default: turn it on with **Show the Odds** in the module settings.

### Modifier

The box on the left of the controls is a flat modifier added to the roll.

- Click **+** / **−**, scroll the mouse wheel over it, or use the arrow keys, to change it by one.
- Click into it and type a number such as `5`, `+3` or `-2`.
- Press **Enter** in the box to roll straight away.

### The Chat Bar

As you add dice and pick a mode, the pool appears in the chat bar as a roll command, such as `/r 1d20adv + 5`, so you can see exactly what will be rolled. You can edit it before rolling: change `/r` to `/gmr` or `/br`, or add a label after `#` (`/r 1d20 + 5 # Attack`). The tray keeps your command and label as you go on adding dice. Press **Enter** in the chat bar, or click **Roll**, to roll it. A message you're typing yourself is never touched.

<img src="assets/docs/dicetray-screenshot.webp" alt="The chat bar holding /r 1d20adv + 5, written by the tray below it" width="306">

### Rolling and Clearing

- **Roll** — Rolls the pool (or the command in the chat bar, if you've edited it) and posts the result to chat, labelled with the roll mode if there is one.
- **Clear** (the eraser at the bottom left of the tray) — Resets the entire dice pool: dice, keep modifiers, roll mode and modifier.


### Toggling the Dice Tray
<img src="assets/docs/dicetray-showicon.webp" alt="The D20 toggle button, highlighted, at the end of the chat's roll mode buttons" width="306">

A **D20 icon button** is added at the end of the chat's roll mode buttons (public, private GM, blind and so on). Click it to show or hide the dice tray; it dims while the tray is hidden. Your preference is saved per client and persists between sessions.

The **Theme** setting switches the tray between dark and light.

<img src="assets/docs/themes.webp" alt="The same tray in the dark theme and the light theme" width="678">

### Pop-out Tray

The tray can also open in its own window that you can move anywhere on screen. It shares the same dice pool as the sidebar tray, and shows the formula at the top, since the chat bar may be out of sight.

<img src="assets/docs/popout.webp" alt="The pop-out Dice Tray window with 3d8 + 2 in the pool" width="380">

- Click the **Dice Tray** button in the token controls on the left of the screen to open or close it. The **Pop-out Tray Button** setting moves the button to every set of controls, or hides it.
- Turn on **Open the Pop-out Tray on Load** to have it open every time you join.
- The window remembers where you left it.

### Roll Statistics

Click the chart icon at the bottom right of the tray (or **Roll Statistics → Open Statistics** in the module settings) to see who's rolling hot and who's cursed:

- every player's rolls, d20 average against the 10.5 a fair die gives, and natural 20s and 1s
- the d20 spread for the whole party or one player, against what a fair die would give
- the average for every die size
- all time, or just today

<img src="assets/docs/roll-statistics.webp" alt="The Roll Statistics window: each player's rolls, the d20 spread against a fair die, and the average for each die size" width="620">

Every roll made in chat that everyone can see counts, whether from the tray, a character sheet or a macro. Blind, whispered, GM-only and self rolls don't, since their results would show in the statistics. The GM can turn counting off (**Keep Roll Statistics**), choose whether players see each other's figures (**Who Sees Roll Statistics**), and reset everything from the window.

### Keyboard Shortcuts

Under **Game Settings → Configure Controls** you can bind keys to **Show or Hide the Dice Tray**, **Open or Close the Pop-out Tray**, **Roll the Dice Pool** and **Clear the Dice Pool**. They have no keys by default, so they never clash with another module's shortcuts.

---

## Game Systems

The tray works with any system. Some systems start with dice and roll modes that suit them; the GM can change the dice in **Configure Dice** as usual.

<img src="assets/docs/systems.webp" alt="The trays for Daggerheart, Savage Worlds, Pathfinder 2e and Dungeon Crawl Classics, each with its own dice and mode buttons" width="678">

| System | Starting dice | Mode buttons |
|--------|---------------|--------------|
| D&D 5e | D4–D100 | **ADV / DIS** use the system's own advantage, so its chat cards recognise the roll |
| Pathfinder 2e, Starfinder 2e | D4–D100; hold the D20 for DC 5 and DC 11 flat checks | **FOR / MIS**: fortune and misfortune |
| Daggerheart | D4–D20 and **Duality**; hold it for a Hope or Fear Fate roll (the system's `/dr` and `/fr` commands) | **ADV / DIS** add or take away a d6 |
| Savage Worlds (SWADE) | D4–D12, all acing | **WILD**: rolls the Wild Die alongside and keeps the higher |
| Dungeon Crawl Classics | The full dice chain, D3–D100 | none |
| Fate | 4dF, dF and D6 | none |
| Star Wars FFG, Genesys | The narrative dice, with the system's art | none |
| Alien RPG | Base and Stress dice | none |
| Cosmere RPG | D4–D20 and the Plot die | ADV / DIS |
| Shadow of the Demon Lord | D3, D6, D20 | **BOON / BANE** add or take away a d6 |
| Anything else | D4–D100 | ADV / DIS roll twice and keep the better or worse result |

## For Developers

Modules, systems and macros can drive the tray, react to its rolls, or give a game system its own dice and mode buttons. See [docs/API.md](docs/API.md).

## Compatibility

- **Foundry VTT**: v14+
- **Systems**: any; see [Game Systems](#game-systems). Tested in play with Dungeons & Dragons 5e.

---

## License

See [LICENSE](LICENSE) for details.

