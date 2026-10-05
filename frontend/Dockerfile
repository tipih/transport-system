# Static frontend image for the driver app, customer tracking, and operations monitor.
# Copies browser assets and the Nginx proxy configuration; no bundler or backend runs here.
# Docker Compose supplies the TLS certificate mounts and backend connectivity.
FROM nginx:alpine

COPY index.html /usr/share/nginx/html/index.html
COPY styles.css /usr/share/nginx/html/styles.css
COPY app.js /usr/share/nginx/html/app.js
COPY i18n.js /usr/share/nginx/html/i18n.js
COPY offline-db.js /usr/share/nginx/html/offline-db.js
COPY state.js /usr/share/nginx/html/state.js
COPY location.js /usr/share/nginx/html/location.js
COPY sync-manager.js /usr/share/nginx/html/sync-manager.js
COPY scanner.js /usr/share/nginx/html/scanner.js
COPY service-worker.js /usr/share/nginx/html/service-worker.js
COPY track.html /usr/share/nginx/html/track.html
COPY track.css /usr/share/nginx/html/track.css
COPY track.js /usr/share/nginx/html/track.js
COPY monitor.html /usr/share/nginx/html/monitor.html
COPY monitor.css /usr/share/nginx/html/monitor.css
COPY monitor.js /usr/share/nginx/html/monitor.js
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
