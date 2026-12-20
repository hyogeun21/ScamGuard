package com.scamguard.backend.scenario;

import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "scamguard.seed.inv-enabled", havingValue = "true")
public class InvestmentCaseSeedLoader implements CommandLineRunner {
    private final VersionedCaseCatalog catalog;
    public InvestmentCaseSeedLoader(VersionedCaseCatalog catalog) { this.catalog = catalog; }
    @Override public void run(String... args) throws Exception { catalog.install("INV"); }
}
