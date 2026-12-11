/**
 * Location & Area Coordinate Service
 * Resolves city and neighborhood/locality strings to geographic coordinates
 * and aggregates room availability by area without exposing private user PII.
 */

const LOCALITY_COORDINATES = [
  { keywords: ['karwand naka', 'karwand'], area: 'Karwand Naka', city: 'Shirpur', lat: 21.3585, lng: 74.8898 },
  { keywords: ['rcpit', 'r. c. patel', 'r c patel'], area: 'RCPIT Campus Area', city: 'Shirpur', lat: 21.3618, lng: 74.8788 },
  { keywords: ['nmims', 'mukesh patel'], area: 'NMIMS Campus', city: 'Shirpur', lat: 21.3315, lng: 74.8475 },
  { keywords: ['nimzari naka', 'nimzari'], area: 'Nimzari Naka', city: 'Shirpur', lat: 21.3532, lng: 74.8772 },
  { keywords: ['subhash nagar'], area: 'Subhash Nagar', city: 'Shirpur', lat: 21.3498, lng: 74.8842 },
  { keywords: ['shahada road', 'college corner'], area: 'Shahada Road', city: 'Shirpur', lat: 21.3442, lng: 74.8715 },
  { keywords: ['market area', 'main road'], area: 'Shirpur Market Area', city: 'Shirpur', lat: 21.3478, lng: 74.8805 },
  { keywords: ['campus central', 'admin hq'], area: 'Campus Central', city: 'Shirpur', lat: 21.3489, lng: 74.8812 }
];

const CITY_COORDINATES = {
  shirpur: { lat: 21.3489, lng: 74.8812, label: 'Shirpur' },
  dhule: { lat: 20.9042, lng: 74.7749, label: 'Dhule' },
  jalgaon: { lat: 21.0077, lng: 75.5626, label: 'Jalgaon' },
  nashik: { lat: 19.9975, lng: 73.7898, label: 'Nashik' },
  pune: { lat: 18.5204, lng: 73.8567, label: 'Pune' },
  mumbai: { lat: 19.0760, lng: 72.8777, label: 'Mumbai' },
  bengaluru: { lat: 12.9716, lng: 77.5946, label: 'Bengaluru' },
  bangalore: { lat: 12.9716, lng: 77.5946, label: 'Bengaluru' },
  delhi: { lat: 28.6139, lng: 77.2090, label: 'New Delhi' },
  hyderabad: { lat: 17.3850, lng: 78.4867, label: 'Hyderabad' },
  indore: { lat: 22.7196, lng: 75.8577, label: 'Indore' },
  ahmedabad: { lat: 23.0225, lng: 72.5714, label: 'Ahmedabad' },
  nagpur: { lat: 21.1458, lng: 79.0882, label: 'Nagpur' },
  chennai: { lat: 13.0827, lng: 80.2707, label: 'Chennai' }
};

/**
 * Computes a small deterministic offset from a string so distinct unknown areas
 * in the same city do not stack directly on top of one another.
 */
function deterministicOffset(seedStr) {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = ((hash << 5) - hash) + seedStr.charCodeAt(i);
    hash |= 0;
  }
  const latOffset = ((hash % 100) / 100) * 0.012;
  const lngOffset = (((hash >> 8) % 100) / 100) * 0.012;
  return { latOffset, lngOffset };
}

/**
 * Extracts a clean primary area name and resolves [lat, lng] coordinates.
 */
function resolveAreaLocation(city, preferredLocation) {
  const rawCity = (city || 'Shirpur').trim();
  const rawLoc = (preferredLocation || '').trim();
  const combined = `${rawLoc} ${rawCity}`.toLowerCase();

  // Extract primary segment before "/" for grouping
  const primarySegment = rawLoc
    ? rawLoc.split('/')[0].trim()
    : rawCity;

  // Match known localities first
  for (const entry of LOCALITY_COORDINATES) {
    if (entry.keywords.some((kw) => rawLoc.toLowerCase().includes(kw) || combined.includes(kw))) {
      // Preserve primary segment if it matches a known locality cleanly
      return {
        areaKey: `${entry.city.toLowerCase()}::${entry.area.toLowerCase()}`,
        areaName: entry.area,
        city: rawCity || entry.city,
        searchQuery: entry.area.replace(/\s+Area$/i, ''),
        lat: entry.lat,
        lng: entry.lng
      };
    }
  }

  // Fallback to known city center + deterministic offset per locality
  const cityMatch = CITY_COORDINATES[rawCity.toLowerCase()];
  if (cityMatch) {
    const areaLabel = primarySegment && primarySegment.toLowerCase() !== 'not specified'
      ? primarySegment
      : cityMatch.label;
    const { latOffset, lngOffset } = deterministicOffset(areaLabel.toLowerCase());
    return {
      areaKey: `${cityMatch.label.toLowerCase()}::${areaLabel.toLowerCase()}`,
      areaName: areaLabel,
      city: cityMatch.label,
      searchQuery: areaLabel,
      lat: Number((cityMatch.lat + latOffset).toFixed(5)),
      lng: Number((cityMatch.lng + lngOffset).toFixed(5))
    };
  }

  // Default fallback to Shirpur hub if unknown city
  const fallbackLabel = primarySegment || rawCity || 'Local Area';
  const { latOffset, lngOffset } = deterministicOffset(fallbackLabel.toLowerCase());
  return {
    areaKey: `shirpur::${fallbackLabel.toLowerCase()}`,
    areaName: fallbackLabel,
    city: rawCity || 'Shirpur',
    searchQuery: fallbackLabel,
    lat: Number((21.3489 + latOffset).toFixed(5)),
    lng: Number((74.8812 + lngOffset).toFixed(5))
  };
}

/**
 * Aggregates profile rows into area-level room availability summaries.
 */
function aggregateRoomAvailabilityByArea(rows) {
  const areaMap = new Map();

  for (const row of rows) {
    if (!row.preferred_location || row.preferred_location === 'Not Specified') {
      continue;
    }

    const resolved = resolveAreaLocation(row.city, row.preferred_location);
    if (!areaMap.has(resolved.areaKey)) {
      areaMap.set(resolved.areaKey, {
        area: resolved.areaName,
        city: resolved.city,
        search_query: resolved.searchQuery,
        lat: resolved.lat,
        lng: resolved.lng,
        available_count: 0,
        girls_count: 0,
        boys_count: 0,
        min_rent: null,
        max_rent: null,
        campuses: new Set(),
        localities: new Set()
      });
    }

    const bucket = areaMap.get(resolved.areaKey);
    bucket.available_count += 1;

    const genderLower = (row.gender || '').toLowerCase();
    if (genderLower === 'female') bucket.girls_count += 1;
    else if (genderLower === 'male') bucket.boys_count += 1;

    const minB = parseFloat(row.min_budget);
    const maxB = parseFloat(row.max_budget);
    if (!isNaN(minB) && minB > 0) {
      bucket.min_rent = bucket.min_rent === null ? minB : Math.min(bucket.min_rent, minB);
    }
    if (!isNaN(maxB) && maxB > 0) {
      bucket.max_rent = bucket.max_rent === null ? maxB : Math.max(bucket.max_rent, maxB);
    }

    if (row.college_or_workplace) {
      bucket.campuses.add(row.college_or_workplace.trim());
    }
    if (row.preferred_location) {
      bucket.localities.add(row.preferred_location.trim());
    }
  }

  return Array.from(areaMap.values())
    .map((b) => ({
      area: b.area,
      city: b.city,
      search_query: b.search_query,
      lat: b.lat,
      lng: b.lng,
      available_count: b.available_count,
      girls_count: b.girls_count,
      boys_count: b.boys_count,
      min_rent: b.min_rent,
      max_rent: b.max_rent,
      campuses: Array.from(b.campuses).slice(0, 3),
      localities: Array.from(b.localities).slice(0, 4)
    }))
    .sort((a, b) => b.available_count - a.available_count);
}

module.exports = {
  resolveAreaLocation,
  aggregateRoomAvailabilityByArea
};
