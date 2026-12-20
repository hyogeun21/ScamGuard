package com.scamguard.backend.scenario;

import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "scamguard.seed.travel-enabled", havingValue = "true")
public class TravelCaseSeedLoader implements CommandLineRunner {
    private final VersionedCaseCatalog catalog;
    public TravelCaseSeedLoader(VersionedCaseCatalog catalog) { this.catalog = catalog; }
    @Override public void run(String... args) throws Exception { catalog.install("TRAVEL"); }
}
