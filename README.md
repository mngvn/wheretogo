# wheretogo
Where I currently want to go in the world

A vintage travel-poster search: type a city or country, blast off in a rocket, spin the globe to it, and land on a map with postcards of the top things to do. Published with GitHub Pages from `site/`.

- `site/index.html`, `site/style.css`, `site/app.js`: the whole site.
- `site/passport.js`: My passport, a wish list of places marked *Want to go* or *Been there* plus the sights you starred, pinned on a little globe. It is kept in this browser (`localStorage`, `wheretogo.list.v1`) and can be shared as a link (`#list=…`) that someone else can add to their own.
- `site/data/destinations.json`: about 40 curated destinations, six things to do each, with coordinates and photos from Wikipedia.
- `site/data/countries-110m.json` and `site/vendor/`: world map (Natural Earth via world-atlas), d3, topojson-client and Leaflet.

Searching anywhere else uses Photon (OpenStreetMap) for place suggestions, Nominatim as a fallback, and Wikipedia for nearby sights. Basemap: Esri / National Geographic.

Push to `main` to redeploy.
