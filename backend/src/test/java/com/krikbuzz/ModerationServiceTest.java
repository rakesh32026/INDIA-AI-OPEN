package com.krikbuzz;

import com.krikbuzz.service.ModerationService;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ModerationServiceTest {
    @Test
    void blocksDirectAndObfuscatedAbuseAndAllowsBanter() {
        assertTrue(ModerationService.wordFilter("What a brilliant six by India!").allowed());
        assertTrue(ModerationService.wordFilter("That bowling was terrible today").allowed());
        assertFalse(ModerationService.wordFilter("you f.u.c.k.i.n.g idiot").allowed());
        assertFalse(ModerationService.wordFilter("absolute sh1t umpiring").allowed());
    }
}
