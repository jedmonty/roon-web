# Equal loudness: more bass the softer you play

The softer music plays, the less of its bass (and a little less of its treble) we hear. These are the *Fletcher-Munson* or *equal-loudness* curves. Roon Web can make up for it by loading another of your Roon DSP presets as the volume changes. It's off until you turn it on, for each zone separately.

**You need** Deep Roon, a zone of one device (not a group), and a volume Roon can set. A volume in dB is best: with a scale of 0 to 100, set the steps by ear.

## 1. Make the presets in Roon

Roon can't read a parametric EQ from a file, so they're typed in once. In Roon's own app, open the zone's **DSP Engine** (MUSE):

1. Set *Headroom adjustment* to the value below the table, **the same in every preset**. It makes room for the bass, and keeps the level the same when another preset is loaded.
2. Add a *Parametric EQ* with two bands: a **low shelf** at 120 Hz, Q 0.4, and a **high shelf** at 10,000 Hz, Q 1.0.
3. Set both gains from the first row and save it as a preset called `Loudness 0`. Change the two gains, save as `Loudness 1`, and so on.

| Preset | Volume | Half: low shelf | Half: high shelf | Full: low shelf | Full: high shelf |
|---|---|---|---|---|---|
| Loudness 0 | your normal loud level | 0 dB | 0 dB | 0 dB | 0 dB |
| Loudness 1 | 5 dB softer | +1.5 dB | +0.5 dB | +2.5 dB | +1 dB |
| Loudness 2 | 10 dB softer | +2.5 dB | +1 dB | +5.5 dB | +1.5 dB |
| Loudness 3 | 15 dB softer | +4 dB | +1.5 dB | +8 dB | +2.5 dB |
| Loudness 4 | 20 dB softer | +5.5 dB | +1.5 dB | +11 dB | +3.5 dB |
| Loudness 5 | 25 dB softer | +7 dB | +2 dB | +13.5 dB | +4 dB |
| Loudness 6 | 30 dB softer | +8 dB | +2.5 dB | +16 dB | +5 dB |
| Loudness 7 | 35 dB softer | +9.5 dB | +3 dB | +18.5 dB | +5.5 dB |

**Headroom adjustment: −9 dB for half, −18 dB for full.** Start with *half*: many find the full correction too much, and small speakers may not manage that much bass. You'll turn the volume up to make up for the headroom, so find your normal loud level again with `Loudness 0` loaded.

A preset holds all of the zone's DSP settings, so put anything else you use (room correction, crossfeed …) in each of them.

*Where the numbers come from:* the difference between the curves of ISO 226:2003, from 80 phon (your loud level) down. The two bands follow it to within about 1 dB from 31 Hz to 10 kHz.

## 2. Set up the steps in Roon Web

1. Load `Loudness 0` and set the volume to your normal loud level.
2. Open **Settings → DSP presets by volume** (or *Change with the volume …* in the DSP popup) and pick the zone. It suggests eight steps, 5 dB apart, down from the volume it's at (each starts a little below the volume its preset is for, so that it reaches to both sides of it), with presets called `Loudness 0` to `Loudness 7` already in place.
3. Change what you like. *Space evenly* fills in the volumes between the first and the last.
4. Turn on **Presets follow the volume**.

## What it does

- It waits until the volume has been still for a second and a half, and loads a preset only when the volume has come to another step: Roon pauses the music for a moment each time.
- It works while Roon Web's connector runs, whichever app or remote changes the volume.
- It leaves the DSP alone while DSP is off, another preset is loaded, or the preset has changes you haven't saved in Roon. Load one of the steps' presets again to go on.
