# Equal loudness: more bass the softer you play

The softer music plays, the less of its bass (and a little less of its treble) we hear. These are the *Fletcher-Munson* or *equal-loudness* curves. Roon Web can make up for it by loading another of your Roon DSP presets as the volume changes. It's off until you turn it on, for each zone separately.

**You need** Deep Roon, a zone of one device (not a group), and a volume Roon can set. A volume in dB is best: with a scale of 0 to 100, set the steps by ear.

## 1. Make the presets in Roon

Roon can't read a parametric EQ from a file, so the values are typed in once. Choose a strength first, and use the same one for all eight presets:

- **Half strength**: start here. Many find the full correction too much, and it asks a lot of small speakers.
- **Full strength**: the whole difference between the curves. It needs speakers and an amplifier that can manage +18.5 dB of deep bass at a low volume.

### The same in every preset

| Setting in Roon's DSP Engine (MUSE) | Half strength | Full strength |
|---|---|---|
| **Headroom adjustment** | **−9 dB** | **−18 dB** |
| **Parametric EQ, band 1** | Low shelf, 120 Hz, Q 0.4 | Low shelf, 120 Hz, Q 0.4 |
| **Parametric EQ, band 2** | High shelf, 10,000 Hz, Q 1.0 | High shelf, 10,000 Hz, Q 1.0 |

The headroom makes room for the bass, so it doesn't clip. It has to be the same in all eight, `Loudness 0` too, or the music gets louder or softer whenever another preset is loaded.

### What changes: the two gains

**Half strength** (headroom −9 dB in every preset)

| Preset | For a volume | Low shelf gain (120 Hz, Q 0.4) | High shelf gain (10,000 Hz, Q 1.0) |
|---|---|---|---|
| Loudness 0 | at your normal loud level | 0 dB | 0 dB |
| Loudness 1 | 5 dB softer | +1.5 dB | +0.5 dB |
| Loudness 2 | 10 dB softer | +2.5 dB | +1.0 dB |
| Loudness 3 | 15 dB softer | +4.0 dB | +1.5 dB |
| Loudness 4 | 20 dB softer | +5.5 dB | +1.5 dB |
| Loudness 5 | 25 dB softer | +7.0 dB | +2.0 dB |
| Loudness 6 | 30 dB softer | +8.0 dB | +2.5 dB |
| Loudness 7 | 35 dB softer | +9.5 dB | +3.0 dB |

**Full strength** (headroom −18 dB in every preset)

| Preset | For a volume | Low shelf gain (120 Hz, Q 0.4) | High shelf gain (10,000 Hz, Q 1.0) |
|---|---|---|---|
| Loudness 0 | at your normal loud level | 0 dB | 0 dB |
| Loudness 1 | 5 dB softer | +2.5 dB | +1.0 dB |
| Loudness 2 | 10 dB softer | +5.5 dB | +1.5 dB |
| Loudness 3 | 15 dB softer | +8.0 dB | +2.5 dB |
| Loudness 4 | 20 dB softer | +11.0 dB | +3.5 dB |
| Loudness 5 | 25 dB softer | +13.5 dB | +4.0 dB |
| Loudness 6 | 30 dB softer | +16.0 dB | +5.0 dB |
| Loudness 7 | 35 dB softer | +18.5 dB | +5.5 dB |

### Typing them in

1. In Roon's own app, open the zone's **DSP Engine**. Turn on *Headroom management* and set the adjustment from the first table.
2. Add a **Parametric EQ** with the two bands from the first table. Leave both gains at 0 dB and any other band off.
3. Save it as a preset called `Loudness 0`.
4. Change only the two gains to the next row of the table for your strength, and save it as a new preset, `Loudness 1`. Go on to `Loudness 7`.

A preset holds **all** of the zone's DSP settings, so put anything else you use (room correction, crossfeed …) in place before step 3, and it's in each of them. If room correction boosts anything, it needs headroom of its own on top.

You don't need all eight: with fewer, take every other one, and set the steps 10 dB apart.

### Checking them

The bass boost comes in gradually, so it's less than the gain at 100 Hz and reaches nearly all of it at 20 Hz. The curve in Roon's Parametric EQ should be about this high:

| Preset | Half: 30 Hz | Half: 100 Hz | Half: 1 kHz | Full: 30 Hz | Full: 100 Hz | Full: 1 kHz |
|---|---|---|---|---|---|---|
| Loudness 2 | +2 dB | +1.5 dB | 0 dB | +5 dB | +3 dB | 0 dB |
| Loudness 4 | +5 dB | +3 dB | 0 dB | +10 dB | +6 dB | +0.5 dB |
| Loudness 7 | +8.5 dB | +5.5 dB | +0.5 dB | +16 dB | +10.5 dB | +0.5 dB |

If the curve is much steeper than that, check the Q of the low shelf: 0.4, not 4.

*Where the numbers come from:* the difference between the curves of ISO 226:2003, from 80 phon (your loud level) down, halved for half strength. The two bands follow it to within about 1 dB from 31 Hz to 10 kHz (0.6 dB at half strength). They are calculated, not measured in a room, so trust your ears over the table.

## 2. Set up the steps in Roon Web

1. Load `Loudness 0` and set the volume to your normal loud level. (That's higher than before, because of the headroom.)
2. Open **Settings → DSP presets by volume** (or *Change with the volume …* in the DSP popup) and pick the zone. It suggests eight steps, 5 dB apart, down from the volume it's at (each starts a little below the volume its preset is for, so that it reaches to both sides of it), with presets called `Loudness 0` to `Loudness 7` already in place.
3. Change what you like. *Space evenly* fills in the volumes between the first and the last.
4. Turn on **Presets follow the volume**.

With a normal loud level of −20 dB, the steps it suggests are:

| Step | From | Preset | Used at |
|---|---|---|---|
| 1 | −22 dB | Loudness 0 | −22 dB and louder |
| 2 | −27 dB | Loudness 1 | −27 up to −22 dB |
| 3 | −32 dB | Loudness 2 | −32 up to −27 dB |
| 4 | −37 dB | Loudness 3 | −37 up to −32 dB |
| 5 | −42 dB | Loudness 4 | −42 up to −37 dB |
| 6 | −47 dB | Loudness 5 | −47 up to −42 dB |
| 7 | −52 dB | Loudness 6 | −52 up to −47 dB |
| 8 | −57 dB | Loudness 7 | anything softer than −52 dB |

## What it does

- It waits until the volume has been still for a second and a half, and loads a preset only when the volume has come to another step: Roon pauses the music for a moment each time.
- It works while Roon Web's connector runs, whichever app or remote changes the volume.
- It leaves the DSP alone while DSP is off, another preset is loaded, or the preset has changes you haven't saved in Roon. Load one of the steps' presets again to go on.
