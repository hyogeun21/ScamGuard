package com.scamguard.backend;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "SCAMGUARD_HTTP_TEST_DB_URL", matches = "jdbc:postgresql:.+")
@SpringBootTest
class BackendApplicationTests {

	@Test
	void contextLoads() {
	}

}
