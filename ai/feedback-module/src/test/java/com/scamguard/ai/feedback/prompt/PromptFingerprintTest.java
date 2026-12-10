package com.scamguard.ai.feedback.prompt;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

@DisplayName("최종 프롬프트 고정(지문)")
class PromptFingerprintTest {
    static final String V1_SHA256 = "e07088d63217dfd9003fb33ce272124467f4501adfb96e6340cbe9f1f0f0fbef";
    static final String V2_SHA256 = "0b895e4a45c2aa5ffdb97ad7de37b9028e4f50e5651d6a774f1e1a33e55ccbd1";
    static final String V3_SHA256 = "39ab9003e223ba91ef8b1b7ca958fd86ed734dd057bed1bbe3cfdc0bf7b890c2";

    @Test
    void 현재_버전은_v3() {
        assertThat(PromptBuilder.PROMPT_VERSION).isEqualTo("v3");
    }

    @Test
    void v1_프롬프트_파일이_고정본과_같다() throws Exception {
        assertThat(sha("v1")).isEqualTo(V1_SHA256);
    }

    @Test
    void v2_프롬프트_파일이_고정본과_같다() throws Exception {
        assertThat(sha("v2")).isEqualTo(V2_SHA256);
    }

    @Test
    void v3_프롬프트_파일이_고정본과_같다() throws Exception {
        assertThat(sha("v3")).isEqualTo(V3_SHA256);
    }

    private static String sha(String version) throws Exception {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        for (String f : new String[] {"system-common.md", "scenario-JOB.md", "scenario-SIDE.md", "scenario-INV.md", "scenario-TRAVEL.md"}) {
            try (InputStream in = new ClassPathResource("prompts/" + version + "/" + f).getInputStream()) {
                all.write(in.readAllBytes());
            }
            all.write("\n---\n".getBytes(StandardCharsets.UTF_8));
        }
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(all.toByteArray()));
    }
}
