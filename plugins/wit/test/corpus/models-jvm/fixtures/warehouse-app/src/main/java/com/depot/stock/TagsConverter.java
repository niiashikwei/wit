package com.depot.stock;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;

import java.util.Arrays;
import java.util.List;

@Converter
public class TagsConverter implements AttributeConverter<List<String>, String> {

    private static final String SEP = ",";

    @Override
    public String convertToDatabaseColumn(List<String> tags) {
        return tags == null ? null : String.join(SEP, tags);
    }

    @Override
    public List<String> convertToEntityAttribute(String joined) {
        return joined == null ? List.of() : Arrays.asList(joined.split(SEP));
    }
}
