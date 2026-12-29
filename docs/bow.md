# Bow study

Run npm run bench:synth and open /bow.html on the local server. Compare
the same pitch with Strings. Pressure controls contact time and friction,
speed changes energy and position changes the slip interval. Keep these
and noise in 0–1. The driven delay blends 65% of the returning wave with
35% excitation. Body filters sit outside feedback. This simplifies real
stick/slip physics to keep the fundamental stable during bends.

The two-second draw fades out over another quarter second. Expect one
focused pitch with a noisy attack versus the layered Strings swell.
A human listening comparison is pending. In headless Chromium on Linux,
second renders took 42 ms for violin and 28 ms for cello versus 43 and
51 ms for Strings. These include different setup paths and exclude live
device scheduling. A 48 kHz Node loop took 41–61 ms per ten seconds
after warmup. The tuning and stability tests cover 44.1 and 48 kHz.
Proceed as an optional solo voice within the existing voice budget.
