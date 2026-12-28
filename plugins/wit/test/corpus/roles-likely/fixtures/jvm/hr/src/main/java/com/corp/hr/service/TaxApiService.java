package com.corp.hr.service;

import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;
import java.math.BigDecimal;

@Service
public class TaxApiService {
    private final RestTemplate restTemplate = new RestTemplate();

    public BigDecimal withholdingRate(String country) {
        return restTemplate.getForObject("https://tax.example/rates/" + country, BigDecimal.class);
    }
}
