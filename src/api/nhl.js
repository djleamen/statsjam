import axios from 'axios';

// Configure Sportradar API client
const API_KEY = import.meta.env.VITE_SPORT_RADAR_API_KEY;
// NHL seasons are named after the year they start: 2026-27 is "2026". The
// regular season opens in October, so before September the most recent season
// is the one that started last year.
export const currentSeasonYear = (date = new Date()) =>
  date.getMonth() >= 8 ? date.getFullYear() : date.getFullYear() - 1;

export const SEASON = import.meta.env.VITE_NHL_SEASON || String(currentSeasonYear());

// The configured season and the two before it, newest first. Used as a
// fallback chain when the newest season has no data yet (e.g. no playoffs).
export const recentSeasons = () => {
  const year = Number(SEASON);
  return [year, year - 1, year - 2].map(String);
};

// Use proxy in development, direct API in production
const baseURL = import.meta.env.DEV 
  ? '/api/sportradar/nhl/trial/v7/en'
  : 'https://api.sportradar.com/nhl/trial/v7/en';

const api = axios.create({
  baseURL: baseURL,
  params: { api_key: API_KEY },
  timeout: 10000,
  headers: {
    'Accept': 'application/json',
    'User-Agent': 'StatsJam/1.0'
  }
});

// Add response interceptor to handle common errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    console.error('API Request Failed:', {
      url: error.config?.url,
      method: error.config?.method,
      status: error.response?.status,
      message: error.message,
      code: error.code
    });
    
    if (error.code === 'ENOTFOUND' || error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT') {
      console.warn('Network connectivity issue detected');
      error.message = 'Network connection failed. Please check your internet connection and try again.';
    } else if (error.response?.status === 429) {
      console.warn('Rate limit exceeded. Please wait before making more requests.');
      error.message = 'Rate limit exceeded. Please wait and try again.';
    } else if (error.response?.status === 403) {
      console.warn('API access forbidden. Check your API key.');
      error.message = 'Access forbidden. Please check your API key.';
    } else if (error.response?.status === 404) {
      console.warn('Resource not found:', error.config?.url);
      error.message = 'Resource not found.';
    } else if (error.response?.status === 500) {
      console.warn('Server error:', error.config?.url);
      error.message = 'Server error. Please try again later.';
    }
    return Promise.reject(error);
  }
);


// The trial API allows roughly one request per second, and the Team and
// Player pages read the same profile document several times (profile, roster,
// per-season stats). Share one request per URL for a few minutes instead of
// re-fetching it back to back and tripping the rate limit.
const PROFILE_TTL_MS = 5 * 60 * 1000;
const profileCache = new Map(); // url -> { request: Promise<data>, at: number }

export const getCachedProfile = (url) => {
  const cached = profileCache.get(url);
  if (cached && Date.now() - cached.at < PROFILE_TTL_MS) return cached.request;

  const request = api.get(url).then((res) => res.data);
  // Don't keep a failed request around; the next caller should retry.
  request.catch(() => {
    if (profileCache.get(url)?.request === request) profileCache.delete(url);
  });
  profileCache.set(url, { request, at: Date.now() });
  return request;
};

export const clearProfileCache = () => profileCache.clear();

const teamProfileUrl = (teamId) => `/teams/${encodeURIComponent(teamId)}/profile.json`;
const playerProfileUrl = (playerId) => `/players/${encodeURIComponent(playerId)}/profile.json`;

// Mock data for development when API is unavailable
const mockTeams = [
  {
    id: "583ec825-fb46-11e1-82cb-f4ce4684ea4c",
    name: "Rangers",
    market: "New York",
    alias: "NYR",
    conference: { name: "Eastern Conference" },
    division: { name: "Metropolitan" }
  },
  {
    id: "583ec773-fb46-11e1-82cb-f4ce4684ea4c",
    name: "Bruins", 
    market: "Boston",
    alias: "BOS",
    conference: { name: "Eastern Conference" },
    division: { name: "Atlantic" }
  },
  {
    id: "583ec5fd-fb46-11e1-82cb-f4ce4684ea4c",
    name: "Maple Leafs",
    market: "Toronto", 
    alias: "TOR",
    conference: { name: "Eastern Conference" },
    division: { name: "Atlantic" }
  },
  {
    id: "583ec50e-fb46-11e1-82cb-f4ce4684ea4c",
    name: "Lightning",
    market: "Tampa Bay",
    alias: "TBL", 
    conference: { name: "Eastern Conference" },
    division: { name: "Atlantic" }
  },
  {
    id: "583ec87d-fb46-11e1-82cb-f4ce4684ea4c",
    name: "Oilers",
    market: "Edmonton",
    alias: "EDM",
    conference: { name: "Western Conference" }, 
    division: { name: "Pacific" }
  },
  {
    id: "583ec928-fb46-11e1-82cb-f4ce4684ea4c",
    name: "Kings",
    market: "Los Angeles",
    alias: "LAK",
    conference: { name: "Western Conference" },
    division: { name: "Pacific" }
  },
  {
    id: "583ec8d4-fb46-11e1-82cb-f4ce4684ea4c",
    name: "Avalanche", 
    market: "Colorado",
    alias: "COL",
    conference: { name: "Western Conference" },
    division: { name: "Central" }
  },
  {
    id: "583ec56e-fb46-11e1-82cb-f4ce4684ea4c",
    name: "Blackhawks",
    market: "Chicago", 
    alias: "CHI",
    conference: { name: "Western Conference" },
    division: { name: "Central" }
  }
];

// Fetch all teams (filter out non-NHL teams like national teams)
export const getTeams = async () => {
  console.log('🏒 Fetching NHL teams...');
  
  try {
    const response = await api.get('/league/teams.json');
    console.log('✅ API Response received:', response.status);
    console.log('🔍 Raw teams data:', response.data.teams);

    // Guard against unexpected response shapes (e.g. missing teams array)
    const teams = Array.isArray(response.data?.teams) ? response.data.teams : [];

    // Log team structure to understand the data
    if (teams.length > 0) {
      console.log('📊 Sample team structure:', teams[0]);
    }

    // Filter out non-NHL teams based on known patterns
    const nhlTeams = teams.filter(team => {
      // Filter out national teams
      const nationalTeams = ['Team Canada', 'Team Finland', 'Team Sweden', 'Team USA', 'Team Czech Republic'];
      if (nationalTeams.includes(`${team.market} ${team.name}`) || 
          ['Canada', 'Finland', 'Sweden', 'USA'].includes(team.name)) {
        return false;
      }
      
      // Filter out division entries
      if (team.name === 'Division') {
        return false;
      }
      
      // Filter out special team entries (Hughes, MacKinnon, Matthews, McDavid, TBD)
      const specialTeams = ['Hughes', 'MacKinnon', 'Matthews', 'McDavid', 'TBD'];
      if (specialTeams.includes(team.name)) {
        return false;
      }
      
      // Filter out European teams
      const europeanTeams = ['EHC Red Bull Munchen', 'Eisbaren Berlin', 'SC Bern'];
      if (europeanTeams.includes(team.name)) {
        return false;
      }
      
      // Keep teams that look like NHL teams (have proper market and name)
      return team.market && team.name && team.alias;
    });
    
    const mappedTeams = nhlTeams.map((t) => {
      let standardizedConferenceName = null;
      if (t.conference?.name) {
        const apiConfNameLower = t.conference.name.toLowerCase();
        if (apiConfNameLower.includes('eastern')) {
          standardizedConferenceName = 'Eastern Conference';
        } else if (apiConfNameLower.includes('western')) {
          standardizedConferenceName = 'Western Conference';
        } else {
          standardizedConferenceName = t.conference.name; // Keep original if not Eastern/Western
        }
      }

      const divisionObject = t.division ? { name: t.division.name } : null;

      return {
        id: t.id,
        name: t.name,
        market: t.market,
        alias: t.alias,
        conference: standardizedConferenceName ? { name: standardizedConferenceName } : null,
        division: divisionObject,
      };
    });
    
    console.log('🏆 Filtered NHL teams:', mappedTeams);
    console.log('📈 Team count:', mappedTeams.length);
    return mappedTeams;
    
  } catch (error) {
    // Log only safe fields. error.config/request/response carry the request
    // params (including api_key), so dumping them would leak the key to the
    // browser console.
    console.error('❌ API Error Details:', {
      message: error.message,
      status: error.response?.status,
      code: error.code
    });
    
    // Check if it's a network error and we're in development
    if ((error.code === 'ENOTFOUND' || error.code === 'ECONNREFUSED' || 
         error.code === 'ETIMEDOUT' || error.message.includes('network') || 
         error.message.includes('TLS')) && import.meta.env.DEV) {
      console.warn('🚨 API unavailable, using mock data for development');
      console.log('🎭 Mock teams loaded:', mockTeams.length);
      return mockTeams;
    }
    
    throw error;
  }
};

// Fetch team roster
export const getTeamRoster = (teamId) =>
  getCachedProfile(teamProfileUrl(teamId)).then((data) => {
    const players = data.players || [];
    console.log('Number of players in roster:', players.length);
    if (players.length > 0) {
      console.log('Sample player data:', players[0]);
    }
    return players;
  });

// Fetch player profile
export const getPlayer = (playerId) => getCachedProfile(playerProfileUrl(playerId));

// Fetch player season statistics
export const getPlayerStats = async (playerId, seasonType = 'REG') => {
  console.log(`Fetching player stats for: ${playerId}, season type: ${seasonType}`);

  try {
    const playerData = await getCachedProfile(playerProfileUrl(playerId));

    console.log('Player basic info:', {
      id: playerData.id,
      name: playerData.full_name,
      position: playerData.primary_position,
      draft_year: playerData.draft?.year
    });

    if (!playerData.seasons || playerData.seasons.length === 0) {
      console.warn('No seasons data found in player profile');
      return null;
    }

    const filteredSeasons = playerData.seasons
      .filter(season => season.type === seasonType)
      .sort((a, b) => b.year - a.year);

    if (filteredSeasons.length === 0) {
      console.warn(`No ${seasonType} season statistics found`);
      return null;
    }

    const currentSeason = filteredSeasons[0];
    console.log(`Using ${currentSeason.year} ${seasonType} season statistics`);

    if (!currentSeason.teams || currentSeason.teams.length === 0) {
      console.warn('No team statistics found for current season');
      return null;
    }

    const currentTeam = currentSeason.teams[currentSeason.teams.length - 1];

    if (!currentTeam.statistics && !currentTeam.goaltending) {
      console.warn('No statistics or goaltending data found for current team');
      return null;
    }

    return {
      season: currentSeason,
      team: currentTeam,
      statistics: currentTeam.statistics || null,
      goaltending: currentTeam.goaltending || null,
      time_on_ice: currentTeam.time_on_ice || null
    };
  } catch (error) {
    console.error('Failed to fetch player statistics:', error.response?.status, error.message);
    return null;
  }
};

// Fetch team season statistics. The Team page reads `own_record` from the
// seasonal statistics document, so only that endpoint is useful. Fall back one
// season when the current one has no data yet (e.g. before opening night).
export const getTeamStats = async (teamId) => {
  const safeTeamId = encodeURIComponent(teamId);

  for (const season of recentSeasons().slice(0, 2)) {
    try {
      const response = await api.get(`/seasons/${season}/REG/teams/${safeTeamId}/statistics.json`);
      return response.data;
    } catch (error) {
      console.log('No %s REG statistics for team: %s %s', season, error.response?.status, error.message);
    }
  }

  console.warn('No team statistics found');
  return null;
};

// Fetch team profile and stats
export const getTeam = (teamId) => getCachedProfile(teamProfileUrl(teamId));

// Fetch playoff series schedule
export const getPlayoffSchedule = (season = SEASON) => {
  console.log(`🔍 Fetching playoff schedule for season: ${season}`);
  return api.get(`/series/${encodeURIComponent(season)}/PST/schedule.json`).then((res) => {
    console.log('🏒 Playoff schedule data:', res.data);
    console.log('🎯 Series count:', res.data?.series?.length || 0);
    if (res.data?.series) {
      res.data.series.forEach((series, index) => {
        console.log(`Series ${index + 1}:`, {
          title: series.title,
          round: series.round,
          status: series.status,
          participants: series.participants?.map(p => `${p.team.market} ${p.team.name}`) || []
        });
      });
    }
    return res.data;
  });
};

// Fetch series statistics for a specific team
export const getSeriesStats = (seriesId, teamId) =>
  api.get(`/series/${encodeURIComponent(seriesId)}/teams/${encodeURIComponent(teamId)}/statistics.json`).then((res) => {
    console.log('Series statistics data:', res.data);
    return res.data;
  });

// Fetch playoff standings
export const getPlayoffStandings = (season = SEASON) =>
  api.get(`/seasons/${encodeURIComponent(season)}/PST/standings.json`).then((res) => {
    console.log('Playoff standings data:', res.data);
    return res.data;
  });
