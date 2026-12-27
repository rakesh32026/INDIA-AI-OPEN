package com.krikbuzz;

import com.krikbuzz.config.DotEnvLoader;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class KrikbuzzApplication {
    public static void main(String[] args) {
        DotEnvLoader.load();
        SpringApplication.run(KrikbuzzApplication.class, args);
    }
}
