package com.mced.remote.security;

import java.io.IOException;
import java.nio.file.*;
import java.util.Set;

public class PathSanitizer {
    private static final Set<String> ALLOWED_EXTENSIONS = Set.of(
        "toml", "json", "yaml", "yml", "properties", "cfg", "conf", "ini",
        "txt", "xml", "js", "ts", "snbt", "json5", "jsonc", "hjson", "mcmeta",
        "zs", "mcfunction", "lang"
    );

    private final Path rootPath;
    private final Path realRoot;

    public PathSanitizer(String root) {
        this.rootPath = Paths.get(root).toAbsolutePath().normalize();
        Path real;
        try {
            real = this.rootPath.toRealPath();
        } catch (IOException e) {
            real = this.rootPath;
        }
        this.realRoot = real;
    }

    /** Resolve symlinks of the deepest existing ancestor so a link can't point outside the root. */
    private Path realOfExistingPart(Path p) throws IOException {
        Path existing = p;
        while (existing != null && !Files.exists(existing, LinkOption.NOFOLLOW_LINKS)) {
            existing = existing.getParent();
        }
        if (existing == null) return p;
        Path real = existing.toRealPath();
        return real.resolve(existing.relativize(p)).normalize();
    }

    public Path sanitize(String inputPath) throws IOException {
        if (inputPath == null || inputPath.isBlank()) return rootPath;

        Path resolved = rootPath.resolve(inputPath).normalize();
        if (!resolved.startsWith(rootPath)) {
            throw new IOException("Path traversal detected: " + inputPath);
        }

        if (!realOfExistingPart(resolved).startsWith(realRoot)) {
            throw new IOException("Path escapes root via symbolic link: " + inputPath);
        }

        // Validate extension on the path itself (not just when file exists)
        // so new files can't bypass the allowlist either.
        if (!Files.isDirectory(resolved)) {
            String name = resolved.getFileName().toString();
            int dot = name.lastIndexOf('.');
            String ext = dot >= 0 ? name.substring(dot + 1).toLowerCase() : "";
            if (!ALLOWED_EXTENSIONS.contains(ext)) {
                throw new IOException("File extension not allowed: " + ext);
            }
        }

        return resolved;
    }

    public Path getRoot() { return rootPath; }
}
