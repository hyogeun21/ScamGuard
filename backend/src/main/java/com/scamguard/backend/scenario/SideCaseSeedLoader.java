package com.scamguard.backend.scenario;

import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "scamguard.seed.side-enabled", havingValue = "true")
public class SideCaseSeedLoader implements CommandLineRunner {
    private final VersionedCaseCatalog catalog;
    public SideCaseSeedLoader(VersionedCaseCatalog catalog) { this.catalog = catalog; }
    @Override public void run(String... args) throws Exception { catalog.install("SIDE"); }
}
