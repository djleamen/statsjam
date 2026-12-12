import React from 'react';
import PropTypes from 'prop-types';
import { Avatar } from '@mui/material';
import { Person } from '@mui/icons-material';

// NHL headshots are keyed by the league's own numeric player id, which
// SportRadar exposes as `reference` (`id` is SportRadar's UUID and never
// matches), and by season, e.g. 20262027 for the season starting in 2026.
const currentSeasonCode = (date = new Date()) => {
  const start = date.getMonth() >= 8 ? date.getFullYear() : date.getFullYear() - 1;
  return `${start}${start + 1}`;
};

const getPlayerPhotoUrl = (nhlPlayerId, teamAlias) => {
  if (!nhlPlayerId || !teamAlias) return null;

  const season = currentSeasonCode();
  const team = teamAlias.toUpperCase();

  return `https://assets.nhle.com/mugs/nhl/${season}/${encodeURIComponent(team)}/${encodeURIComponent(nhlPlayerId)}.png`;
};

const PlayerAvatar = ({ player, size = 40, showFallback = true }) => {
  const photoUrl = getPlayerPhotoUrl(player.reference, player.team?.alias);
  
  return (
    <Avatar
      sx={{
        bgcolor: showFallback ? 'secondary.main' : 'transparent',
        width: size,
        height: size,
        fontSize: size < 40 ? '0.9rem' : '1.2rem',
        border: showFallback ? '2px solid #f0f0f0' : 'none',
      }}
      src={photoUrl}
      alt={
        (player.full_name
          ? `${player.full_name} photo`
          : `${player.first_name} ${player.last_name} photo`)
      }
    >
      {showFallback && <Person />}
    </Avatar>
  );
};

export default PlayerAvatar;

PlayerAvatar.propTypes = {
  player: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    reference: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    team: PropTypes.shape({
      alias: PropTypes.string,
    }),
    full_name: PropTypes.string,
    first_name: PropTypes.string,
    last_name: PropTypes.string,
  }).isRequired,
  size: PropTypes.number,
  showFallback: PropTypes.bool,
};
