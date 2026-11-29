#!/usr/bin/env node
/* scripts/build.js — Standalone Single-File HTML Generator
   Bundles all CSS and JS from viewer/ into a single, zero-dependency,
   portable HTML file: dist/roadmap.html.
   Users and AI agents can drop this single file into ANY project!
*/

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VIEWER_DIR = path.join(ROOT, 'viewer');
const DIST_DIR = path.join(ROOT, 'dist');

if (!fs.existsSync(DIST_DIR)) {
  fs.mkdirSync(DIST_DIR, { recursive: true });
}

console.log('⚡ Compilando Visual Roadmap Standalone Bundle...');

/* Read source files */
let html = fs.readFileSync(path.join(VIEWER_DIR, 'index.html'), 'utf8');
const tokensCss = fs.readFileSync(path.join(VIEWER_DIR, 'tokens.css'), 'utf8');
const viewerCss = fs.readFileSync(path.join(VIEWER_DIR, 'viewer.css'), 'utf8');

const mdJs = fs.readFileSync(path.join(VIEWER_DIR, 'md.js'), 'utf8');
const uiJs = fs.readFileSync(path.join(VIEWER_DIR, 'ui.js'), 'utf8');
const forecastJs = fs.readFileSync(path.join(VIEWER_DIR, 'forecast.js'), 'utf8');
const trustJs = fs.readFileSync(path.join(VIEWER_DIR, 'trust.js'), 'utf8');
const shotsJs = fs.readFileSync(path.join(VIEWER_DIR, 'shots.js'), 'utf8');
const watcherJs = fs.readFileSync(path.join(VIEWER_DIR, 'watcher.js'), 'utf8');
const notificationsJs = fs.readFileSync(path.join(VIEWER_DIR, 'notifications.js'), 'utf8');
const timelineJs = fs.readFileSync(path.join(VIEWER_DIR, 'timeline.js'), 'utf8');
const boardJs = fs.readFileSync(path.join(VIEWER_DIR, 'board.js'), 'utf8');
const appJs = fs.readFileSync(path.join(VIEWER_DIR, 'app.js'), 'utf8');

/* Inline CSS */
const combinedCss = `\n/* Inlined tokens.css */\n${tokensCss}\n\n/* Inlined viewer.css */\n${viewerCss}\n`;
html = html.replace(/<link rel="stylesheet" href="tokens\.css">/, '');
html = html.replace(/<link rel="stylesheet" href="viewer\.css">/, `<style>\n${combinedCss}\n</style>`);

/* Inline Scripts */
const combinedJs = `
  /* md.js */
  ${mdJs}

  /* ui.js */
  ${uiJs}

  /* forecast.js */
  ${forecastJs}

  /* trust.js */
  ${trustJs}

  /* shots.js */
  ${shotsJs}

  /* watcher.js */
  ${watcherJs}

  /* notifications.js */
  ${notificationsJs}

  /* timeline.js */
  ${timelineJs}

  /* board.js */
  ${boardJs}

  /* app.js */
  ${appJs}
`;

html = html.replace(/<script src="md\.js"><\/script>/, '');
html = html.replace(/<script src="ui\.js"><\/script>/, '');
html = html.replace(/<script src="forecast\.js"><\/script>/, '');
html = html.replace(/<script src="trust\.js"><\/script>/, '');
html = html.replace(/<script src="shots\.js"><\/script>/, '');
html = html.replace(/<script src="watcher\.js"><\/script>/, '');
html = html.replace(/<script src="notifications\.js"><\/script>/, '');
html = html.replace(/<script src="timeline\.js"><\/script>/, '');
html = html.replace(/<script src="board\.js"><\/script>/, '');
html = html.replace(/<script src="app\.js"><\/script>/, `<script>\n${combinedJs}\n</script>`);

/* Write standalone HTML */
const destFile = path.join(DIST_DIR, 'roadmap.html');
fs.writeFileSync(destFile, html, 'utf8');

const sizeKb = (fs.statSync(destFile).size / 1024).toFixed(1);
console.log(`✅ Bundle standalone generado con éxito: ${destFile} (${sizeKb} KB)`);
console.log(`🚀 Este archivo único puede copiarse a cualquier proyecto sin servidores ni dependencias.`);

/* The Claude Code plugin ships the same protocol init installs */
const skillCopy = path.join(ROOT, 'skills', 'visual-roadmap', 'SKILL.md');
fs.mkdirSync(path.dirname(skillCopy), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'SKILL.md'), skillCopy);
