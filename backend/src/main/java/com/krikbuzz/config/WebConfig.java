package com.krikbuzz.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.PathResourceResolver;

import java.io.IOException;

/**
 * Enables CORS for local dev and serves the built React JS frontend with SPA fallback.
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOriginPatterns("*")
                .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS")
                .allowedHeaders("*");
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/**")
                .addResourceLocations("classpath:/static/", "file:client/dist/", "file:../client/dist/")
                .resourceChain(true)
                .addResolver(new PathResourceResolver() {
                    @Override
                    protected Resource getResource(String resourcePath, Resource location) throws IOException {
                        String path = (resourcePath == null || resourcePath.isBlank()) ? "index.html" : resourcePath;
                        if (path.startsWith("api/") || path.equals("ws")) {
                            return null;
                        }
                        Resource requested = location.createRelative(path);
                        if (requested.exists() && requested.isReadable() && requested.contentLength() >= 0) {
                            return requested;
                        }
                        if (path.contains(".")) {
                            return null;
                        }
                        Resource fallback = location.createRelative("index.html");
                        if (fallback.exists() && fallback.isReadable()) {
                            return fallback;
                        }
                        Resource index = new ClassPathResource("static/index.html");
                        return index.exists() ? index : null;
                    }
                });
    }
}
