package com.scamguard.ai.feedback.input;

import java.util.regex.Pattern;

public final class ReasonSanitizer {
    public static final int MAX_LENGTH = 500;
    public static final String MASK = "[개인정보 마스킹]";

    private static final Pattern RRN = Pattern.compile("\\d{6}\\s*-\\s*[1-4]\\d{6}");
    private static final Pattern PHONE = Pattern.compile("01[016789][-\\s.]?\\d{3,4}[-\\s.]?\\d{4}");
    private static final Pattern EMAIL = Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}");
    private static final Pattern LONG_DIGITS = Pattern.compile("\\d[\\d-]{9,}\\d");
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cntrl}&&[^\\n]]");

    private ReasonSanitizer() {}

    public static String sanitize(String reason) {
        if (reason == null) {
            return "";
        }
        String s = CONTROL.matcher(reason).replaceAll(" ");
        s = RRN.matcher(s).replaceAll(MASK);
        s = PHONE.matcher(s).replaceAll(MASK);
        s = EMAIL.matcher(s).replaceAll(MASK);
        s = LONG_DIGITS.matcher(s).replaceAll(MASK);
        s = s.replace('<', '＜').replace('>', '＞');
        s = s.replaceAll("[ \\t]+", " ").strip();
        if (s.length() > MAX_LENGTH) {
            s = s.substring(0, MAX_LENGTH) + "…(이하 생략)";
        }
        return s;
    }
}
