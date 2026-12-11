const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

const app = require('../app');
const { pool, closePool } = require('../config/database');
const { resolveAreaLocation, aggregateRoomAvailabilityByArea } = require('../services/location.service');

describe('Area Room Availability Map Tests', () => {
  let server;
  let baseUrl;

  before(async () => {
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        baseUrl = `http://localhost:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await closePool();
  });

  test('resolveAreaLocation resolves Shirpur neighborhoods accurately', () => {
    const karwand = resolveAreaLocation('Shirpur', 'Karwand Naka / RCPIT Campus');
    assert.equal(karwand.areaName, 'Karwand Naka');
    assert.equal(karwand.city, 'Shirpur');
    assert.ok(karwand.lat > 21.3 && karwand.lng > 74.8);

    const nmims = resolveAreaLocation('Shirpur', 'NMIMS Campus / Mukesh Patel Park');
    assert.equal(nmims.areaName, 'NMIMS Campus');

    const nimzari = resolveAreaLocation('Shirpur', 'Nimzari Naka / Subhash Nagar');
    assert.equal(nimzari.areaName, 'Nimzari Naka');
  });

  test('resolveAreaLocation falls back cleanly for other cities', () => {
    const pune = resolveAreaLocation('Pune', 'Kothrud / Paud Road');
    assert.equal(pune.city, 'Pune');
    assert.equal(pune.areaName, 'Kothrud');
    assert.ok(pune.lat > 18 && pune.lng > 73);
  });

  test('aggregateRoomAvailabilityByArea groups counts, wings, and rent ranges without PII', () => {
    const sampleRows = [
      {
        city: 'Shirpur',
        preferred_location: 'Karwand Naka / RCPIT Campus',
        gender: 'Male',
        min_budget: 3000,
        max_budget: 4500,
        college_or_workplace: 'RCPIT Shirpur'
      },
      {
        city: 'Shirpur',
        preferred_location: 'Karwand Naka / R. C. Patel Area',
        gender: 'Female',
        min_budget: 2800,
        max_budget: 4200,
        college_or_workplace: 'RCPIT Shirpur'
      },
      {
        city: 'Shirpur',
        preferred_location: 'Nimzari Naka / Subhash Nagar',
        gender: 'Female',
        min_budget: 2500,
        max_budget: 4000,
        college_or_workplace: 'RCPCOP Shirpur'
      },
      {
        city: 'Shirpur',
        preferred_location: 'Not Specified',
        gender: 'Male',
        min_budget: 0,
        max_budget: 0,
        college_or_workplace: null
      }
    ];

    const areas = aggregateRoomAvailabilityByArea(sampleRows);
    assert.equal(areas.length, 2);
    assert.equal(areas[0].area, 'Karwand Naka');
    assert.equal(areas[0].available_count, 2);
    assert.equal(areas[0].boys_count, 1);
    assert.equal(areas[0].girls_count, 1);
    assert.equal(areas[0].min_rent, 2800);
    assert.equal(areas[0].max_rent, 4500);
    assert.equal(areas[1].area, 'Nimzari Naka');
    assert.equal(areas[1].available_count, 1);
  });

  test('Static Leaflet vendor assets and area-map.js are served with 200 OK', async () => {
    const jsRes = await fetch(`${baseUrl}/vendor/leaflet/leaflet.js`);
    assert.equal(jsRes.status, 200);

    const cssRes = await fetch(`${baseUrl}/vendor/leaflet/leaflet.css`);
    assert.equal(cssRes.status, 200);

    const mapScriptRes = await fetch(`${baseUrl}/js/area-map.js`);
    assert.equal(mapScriptRes.status, 200);
  });

  test('Homepage and Find Roommates pages render the Area Availability Map markup', async () => {
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes('id="home-area-map"'));
    assert.ok(homeHtml.includes('/js/area-map.js'));

    const findRes = await fetch(`${baseUrl}/find-roommates`);
    assert.equal(findRes.status, 200);
    const findHtml = await findRes.text();
    assert.ok(findHtml.includes('id="discovery-area-map"'));
    assert.ok(findHtml.includes('Available Rooms by Area'));
  });

  test('GET /api/roommates/map-areas returns aggregated area summaries without PII', async () => {
    const originalQuery = pool.query.bind(pool);
    pool.query = async (sql) => {
      assert.match(sql, /FROM users u/i);
      return {
        rows: [
          {
            city: 'Shirpur',
            preferred_location: 'Karwand Naka / Main Road',
            gender: 'Male',
            min_budget: 2800,
            max_budget: 4000,
            college_or_workplace: 'RCPIT'
          },
          {
            city: 'Shirpur',
            preferred_location: 'NMIMS Campus Area',
            gender: 'Female',
            min_budget: 4500,
            max_budget: 6500,
            college_or_workplace: 'NMIMS Shirpur'
          }
        ]
      };
    };

    try {
      const res = await fetch(`${baseUrl}/api/roommates/map-areas`);
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.success, true);
      assert.equal(json.totalAvailable, 2);
      assert.equal(json.areas.length, 2);
      const serialized = JSON.stringify(json);
      assert.doesNotMatch(serialized, /password_hash|email/i);
    } finally {
      pool.query = originalQuery;
    }
  });
});
