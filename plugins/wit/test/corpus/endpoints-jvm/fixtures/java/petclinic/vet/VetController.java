package org.example.petclinic.vet;

import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

/**
 * Lists the vets. A JSON view by id could be added as
 * {@code @GetMapping("/vets/{id}")} returning a single {@link Vet}.
 */
@Controller
class VetController {

	private final VetRepository vets;

	VetController(VetRepository vets) {
		this.vets = vets;
	}

	@GetMapping("/vets.html")
	public String showVetList(@RequestParam(defaultValue = "1") int page, Model model) {
		model.addAttribute("listVets", vets.findAll(page));
		return "vets/vetList";
	}

	@GetMapping({ "/vets" })
	public @ResponseBody Vets showResourcesVetList() {
		Vets result = new Vets();
		result.getVetList().addAll(this.vets.findAll());
		return result;
	}

}
