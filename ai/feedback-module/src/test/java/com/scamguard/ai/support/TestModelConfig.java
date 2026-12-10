package com.scamguard.ai.support;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;

@TestConfiguration
@Import(TestData.class)
public class TestModelConfig {
    @Bean
    @Primary
    public ScriptedModelClient scriptedModelClient() {
        return new ScriptedModelClient();
    }
}
