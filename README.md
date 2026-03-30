# black-hole-simulation-js

A realistic 3D black hole simulation built with JavaScript and WebGL2.

## Features

- Gravitational lensing around the event horizon
- A turbulent accretion disk with Doppler beaming and temperature falloff
- A photon ring and deep-space procedural star field
- Mouse orbit controls and zoom
- Automatic fallback from WebGL2 to WebGL1, then to a visible canvas renderer

## Run it

1. Make sure Node.js is installed.
2. Start the local server:

```bash
node server.js
```

Optional on Windows if you prefer the package script:

```bash
npm.cmd start
```

3. Open `http://localhost:3000`
4. Check the status text in the top-left panel. It will tell you whether WebGL2, WebGL, or the canvas fallback is active.

## Controls

- Drag to orbit the camera
- Scroll to zoom
- Wait a few seconds to let auto orbit resume


