from node:20 as Build
workdir /app
copy package*.json ./
run npm ci
copy . .
run npm run build
From nginx:1.27-alpine As Serve
Copy --from=BUILD /app/dist /usr/share/nginx/html
FROM BUILD AS Test
RUN npm test
