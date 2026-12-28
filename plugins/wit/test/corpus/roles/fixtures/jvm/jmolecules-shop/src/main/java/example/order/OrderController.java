package example.order;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class OrderController {
    @PostMapping("/orders")
    String place() {
        return "ok";
    }
}
