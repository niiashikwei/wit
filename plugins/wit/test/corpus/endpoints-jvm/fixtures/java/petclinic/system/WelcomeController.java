package org.example.petclinic.system;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
class WelcomeController {

	@GetMapping("/")
	public String welcome() {
		return "welcome";
	}

	/*
	 * Kept for the error-page demo, switched off:
	 *
	 * @GetMapping("/oups")
	 * public String triggerException() {
	 *     throw new RuntimeException("Expected: controller used to showcase what happens when an exception is thrown");
	 * }
	 */

}
