package com.mced.remote.config;

import java.io.*;
import java.nio.file.*;
import java.util.Properties;
import java.util.UUID;

public class AgentConfig {
    private static final String CONFIG_FILE = "mced-remote.properties";
    private static final int DEFAULT_PORT = 25580;

    private int port = DEFAULT_PORT;
    private String apiKey;
    private String rootPath;
    private String bindAddress = "127.0.0.1";

    public void load() throws IOException {
        Properties props = new Properties();
        Path configPath = Paths.get(CONFIG_FILE);

        if (Files.exists(configPath)) {
            try (InputStream in = Files.newInputStream(configPath)) {
                props.load(in);
            }
        }

        port = Integer.parseInt(props.getProperty("port", String.valueOf(DEFAULT_PORT)));
        // Default to loopback so the agent is never exposed by accident. Set bind_address=0.0.0.0
        // (and put it behind a firewall / VPN / SSH tunnel / TLS proxy) to allow remote access.
        bindAddress = props.getProperty("bind_address", "127.0.0.1").trim();
        rootPath = props.getProperty("root_path", Paths.get("").toAbsolutePath().toString());

        apiKey = props.getProperty("api_key");
        if (apiKey == null || apiKey.isBlank()) {
            apiKey = UUID.randomUUID().toString();
            props.setProperty("api_key", apiKey);
            props.setProperty("port", String.valueOf(port));
            props.setProperty("root_path", rootPath);
            props.setProperty("bind_address", bindAddress);
            try (OutputStream out = Files.newOutputStream(configPath)) {
                props.store(out, "MCED Remote Agent Configuration\nKeep api_key secret!");
            }
            try {
                Files.setPosixFilePermissions(configPath, java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"));
            } catch (UnsupportedOperationException | IOException ignored) {
                // Non-POSIX filesystem (Windows): rely on the directory's ACLs.
            }
            System.out.println("[MCED-Remote] Generated new API key and saved to " + CONFIG_FILE);
        }
    }

    public String getBindAddress() { return bindAddress; }
    public int getPort() { return port; }
    public String getApiKey() { return apiKey; }
    public String getRootPath() { return rootPath; }
}
