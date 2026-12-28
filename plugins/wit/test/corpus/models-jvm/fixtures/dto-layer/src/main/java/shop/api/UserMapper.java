package shop.api;

import org.mapstruct.Mapper;
import org.mapstruct.Mapping;

@Mapper(componentModel = "spring")
public interface UserMapper {

    @Mapping(target = "email", source = "mail")
    @Mapping(target = "displayName", source = "name")
    UserDto toDto(Object user);
}
