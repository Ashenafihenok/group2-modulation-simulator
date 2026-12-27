# Digital Modulation Lab (Group 2)

Interactive simulator for Assignment 3, Problem 2: BPSK vs 8-PSK, energy and reliability.

**Live app:** https://digital-modulation-lab-1.ai.studio

## Features
- BPSK, QPSK, 8-PSK and 16-QAM with Gray mapping
- AWGN channel, symbol detection and error counting
- Clean and noisy constellations
- Measured and theoretical BER/SER
- Bandwidth and spectral efficiency estimates
- Comparison, illustrative cost and modulation recommendation
- Group 2 comparison and validation page

## How to use
1. Open the live app.
2. Choose the modulation, Eb/N0, number of bits, bit rate and roll-off.
3. Click **Run Link** and read the results.
4. Open **Group 2: BPSK vs 8-PSK** for the group mission.

## Main results (target BER = 0.001)
| Scheme | Required Eb/N0 | Bandwidth at 240 kb/s |
|---|---|---|
| BPSK | 6.79 dB | 300 kHz |
| 8-PSK | 10.01 dB (approximation) | 100 kHz |

## Limitations
AWGN only, perfect coherent detection, no channel coding, idealized bandwidth model. Spectrum price and hardware complexity are assumptions.

Built with Google AI Studio.
