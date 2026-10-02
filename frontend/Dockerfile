FROM nginx:alpine

COPY index.html /usr/share/nginx/html/index.html
COPY styles.css /usr/share/nginx/html/styles.css
COPY app.js /usr/share/nginx/html/app.js
COPY i18n.js /usr/share/nginx/html/i18n.js
COPY state.js /usr/share/nginx/html/state.js
COPY location.js /usr/share/nginx/html/location.js
COPY scanner.js /usr/share/nginx/html/scanner.js
COPY track.html /usr/share/nginx/html/track.html
COPY track.css /usr/share/nginx/html/track.css
COPY track.js /usr/share/nginx/html/track.js
COPY monitor.html /usr/share/nginx/html/monitor.html
COPY monitor.css /usr/share/nginx/html/monitor.css
COPY monitor.js /usr/share/nginx/html/monitor.js
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
