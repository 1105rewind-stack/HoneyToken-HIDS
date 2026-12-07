# Automated Host-Based Intrusion Detection Using Deception Technology (Honey-Tokens)

A lightweight, zero-dependency Host-Based Intrusion Detection System (HIDS) built on Windows 11 with Node.js. The daemon monitors decoy credential files ("honey-tokens") in real time, classifies read vs. write/tampering intent via SHA-256 baseline verification, captures active suspect Windows processes, automatically regenerates deleted trap files, and broadcasts sub-second alerts to a Discord SOC channel.

## Repository Contents
- `daemon.js` – Core Windows 11 HIDS monitoring engine and Discord webhook dispatcher.
- `package.json` – Project manifest and start script.
- `traps/honey_tokens.json` & `traps/aws_prod_keys.csv` – Sample decoy credential files (canary assets).
- `screenshots/` – Demonstration captures showing armed baselines and live Discord SOC alerts.

## Prerequisites & Dependencies
- **Operating System:** Windows 11 (NTFS filesystem)
- **Runtime:** Node.js v18+ LTS (uses native `fs`, `crypto`, `path`, `os`, `child_process`, and `fetch`—zero external `npm` packages required).
- **Alerting Endpoint:** A Discord server text channel with an Incoming Webhook URL.

## Configuration & Setup
1. **Clone the repository:**
   ```powershell
   git clone [https://github.com/](https://github.com/)<YOUR_USERNAME>/HoneyToken-HIDS.git
   cd HoneyToken-HIDS