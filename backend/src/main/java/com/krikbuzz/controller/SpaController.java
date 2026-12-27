package com.krikbuzz.controller;

import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class SpaController {
    @GetMapping(value = {"/", "/index.html"}, produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<Resource> index() {
        Resource cp = new ClassPathResource("static/index.html");
        if (cp.exists() && cp.isReadable()) {
            return ResponseEntity.ok().contentType(MediaType.TEXT_HTML).body(cp);
        }
        Resource local = new FileSystemResource("client/dist/index.html");
        if (local.exists() && local.isReadable()) {
            return ResponseEntity.ok().contentType(MediaType.TEXT_HTML).body(local);
        }
        Resource parent = new FileSystemResource("../client/dist/index.html");
        if (parent.exists() && parent.isReadable()) {
            return ResponseEntity.ok().contentType(MediaType.TEXT_HTML).body(parent);
        }
        return ResponseEntity.notFound().build();
    }
}
