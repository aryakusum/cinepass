const STUDIO_LAYOUTS = {
  IMAX: {
    format: 'IMAX',
    rowsCount: 8,
    colsCount: 14,
    totalSeats: 112,
    aislesAfter: [3, 11],
    label: 'IMAX Curved Stadium'
  },
  '4DX': {
    format: '4DX',
    rowsCount: 6,
    colsCount: 12,
    totalSeats: 72,
    aislesAfter: [4, 8],
    label: '4DX Motion Pods'
  },
  PREMIERE: {
    format: 'Premiere',
    rowsCount: 4,
    colsCount: 6,
    totalSeats: 24,
    aislesAfter: [2, 4],
    label: 'The Premiere Recliner'
  },
  '2D': {
    format: '2D',
    rowsCount: 6,
    colsCount: 10,
    totalSeats: 60,
    aislesAfter: [5],
    label: 'Regular 2D'
  }
};

function getStudioLayout(format) {
  const key = String(format || '2D').trim().toUpperCase();
  return STUDIO_LAYOUTS[key] || STUDIO_LAYOUTS['2D'];
}

function isValidSeatForShowtime(seatCode, rowsCount, colsCount) {
  const match = /^([A-Z])(\d+)$/.exec(String(seatCode || '').trim().toUpperCase());
  if (!match) return false;
  const rowIdx = match[1].charCodeAt(0) - 65;
  const col = Number(match[2]);
  return rowIdx >= 0 && rowIdx < rowsCount && col >= 1 && col <= colsCount;
}

module.exports = {
  STUDIO_LAYOUTS,
  getStudioLayout,
  isValidSeatForShowtime
};
