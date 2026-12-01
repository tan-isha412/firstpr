FROM node:alpine 
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
EXPOSE 5000
USER node
CMD ["npm", "start"]
