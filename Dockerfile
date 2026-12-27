# Stage 1: Build plain JavaScript React frontend
FROM node:22-alpine AS frontend
WORKDIR /app/client
COPY client/package.json ./
RUN npm install --no-audit --no-fund
COPY client/ ./
RUN npm run build

# Stage 2: Build Java 21 Spring Boot backend (includes built frontend in static/)
FROM maven:3.9-eclipse-temurin-21 AS backend
WORKDIR /app/backend
COPY backend/pom.xml ./
RUN mvn -q -B dependency:go-offline
COPY backend/src ./src
COPY --from=frontend /app/client/dist ./src/main/resources/static
RUN mvn -q -B -DskipTests package

# Stage 3: Minimal Java 21 runtime image
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
COPY --from=backend /app/backend/target/krikbuzz-live-1.0.0.jar app.jar
EXPOSE 3000
ENTRYPOINT ["java", "-jar", "app.jar"]
