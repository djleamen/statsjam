# StatsJam - NHL Statistics Hub

![Status](https://img.shields.io/badge/Status-Active-brightgreen)
![React](https://img.shields.io/badge/React-19-blue)
![Material UI](https://img.shields.io/badge/Material--UI-7-purple)
![Vite](https://img.shields.io/badge/Built%20with-Vite-yellow)
![API](https://img.shields.io/badge/API-SportRadar-orange)
![Last Commit](https://img.shields.io/github/last-commit/djleamen/statsjam)

StatsJam is a modern, responsive web application designed to provide fellow NHL fans with comprehensive team and player statistics in an intuitive interface. Whether you're a die-hard fan or just curious about the latest stats, StatsJam has you covered.

![StatsJam Logo](/public/logo-wide.png)

![The NHL Teams page](docs/teams.png)

*Team logos load from ESPN's CDN. When they can't load, as here, the app shows initials.*

## 🏒 Features

- **Complete NHL team directory** with official logos and team statistics
- **Detailed player profiles** with photos and comprehensive statistics  
- **NHL playoff bracket viewer** with tournament series tracking
- **Team roster management** with player navigation and detailed roster cards
- **Separate regular season and playoff statistics** for complete player analysis
- **Position-specific stats display** - tailored metrics for goalies vs. skaters
- **Advanced player metrics** and performance analytics
- **Team statistics dashboard** with comprehensive performance metrics
- **Smart navigation** between teams, players, and playoff data
- **Responsive design** for desktop and mobile devices
- **Fast, modern interface** built with React and Material-UI

## 🚀 Tech Stack

StatsJam leverages modern web technologies to deliver a fast, reliable experience:

- **React 19** - Latest version of the popular front-end library
- **Material-UI 7** - Modern UI component library for React
- **Vite** - Next generation frontend tooling
- **JavaScript** - ES6+ syntax for clean, maintainable code
- **SportRadar NHL API** - Access to comprehensive NHL statistics
- **ESPN CDN** - Team logos
- **NHL asset CDN** (`assets.nhle.com`) - Player headshots

## 📊 Data Sources

All NHL statistics are provided by the [SportRadar NHL API](https://developer.sportradar.com/docs/read/hockey/NHL_v7), ensuring accurate and up-to-date information. Team logos come from ESPN's CDN and player headshots from the NHL's asset CDN.

> **Note**: This application uses the SportRadar trial API, which may have rate limits and seasonal data restrictions. Some statistics may not be available during off-season periods.

## 🛠️ Getting Started

### Prerequisites

- Node.js 20.19+ or 22.12+ (required by Vite 8)
- npm or yarn

### Installation

1. Clone the repository
```bash
git clone https://github.com/djleamen/statsjam.git
cd statsjam
```

2. Install dependencies
```bash
npm install
# or
yarn install
```

3. Create `.env` file with your SportRadar API key
```
SPORT_RADAR_API_KEY=your_api_key_here
# Optional: pin a season by its start year (2026 = the 2026-27 season).
# Leave unset to follow the current season.
# VITE_NHL_SEASON=2026
```

4. Start the development server
```bash
npm run dev
# or
yarn dev
```

5. Open your browser and navigate to `http://localhost:5173`

### Deployment

The browser never talks to SportRadar directly. It calls `/api/sportradar/...` on the app's own origin, and a small proxy (`server/sportradar-proxy.js`) adds the API key on the server and forwards only the endpoints the app uses. That keeps the key out of the JavaScript bundle and gets around SportRadar's lack of CORS support.

- `npm run dev` runs the proxy as Vite middleware, reading `SPORT_RADAR_API_KEY` from `.env`.
- In production, build and start the bundled Node server (Node 20.19+, no extra dependencies), which serves `dist/` and the proxy:

```bash
npm run build
SPORT_RADAR_API_KEY=your_api_key_here PORT=3000 npm start
```

Keep the key in a variable without the `VITE_` prefix: Vite compiles every `VITE_` variable the client reads into the public bundle. An existing `VITE_SPORT_RADAR_API_KEY` in `.env` is still picked up by the proxy, but renaming it is recommended. If a key was ever shipped in a deployed bundle, rotate it in the SportRadar console.

## 📱 Usage

- **Browse teams** - View the complete list of NHL teams with logos and basic info
- **Team details** - Click on any team to view roster, statistics, and team performance
- **Player profiles** - Click on any player to see detailed stats, photos, and career information
- **Playoff bracket** - Navigate to the Playoffs section to view tournament brackets and series
- **Season data** - Access both regular season and playoff statistics where available
- **Responsive design** - Enjoy the same experience on desktop, tablet, or mobile devices

## 📝 License

© 2025 StatsJam. All rights reserved.

---

Created for NHL fans who love statistics and clean design
