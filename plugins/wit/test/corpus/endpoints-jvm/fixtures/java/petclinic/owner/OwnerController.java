package org.example.petclinic.owner;

import java.util.List;

import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.validation.BindingResult;
import org.springframework.web.bind.WebDataBinder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.InitBinder;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.ModelAndView;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

/**
 * Owner pages: search, create, edit and show.
 */
@Controller
class OwnerController {

	private static final String OWNER_FORM = "owners/ownerForm";

	private final OwnerRepository owners;

	OwnerController(OwnerRepository owners) {
		this.owners = owners;
	}

	@InitBinder
	public void setAllowedFields(WebDataBinder binder) {
		binder.setDisallowedFields("id");
	}

	@ModelAttribute("owner")
	public Owner findOwner(@PathVariable(name = "ownerId", required = false) Integer ownerId) {
		return ownerId == null ? new Owner() : owners.findById(ownerId).orElseThrow();
	}

	@GetMapping("/owners/new")
	public String initCreationForm() {
		return OWNER_FORM;
	}

	@PostMapping("/owners/new")
	public String processCreationForm(@Valid Owner owner, BindingResult result, RedirectAttributes flash) {
		if (result.hasErrors()) {
			flash.addFlashAttribute("error", "The owner could not be created.");
			return OWNER_FORM;
		}
		owners.save(owner);
		return "redirect:/owners/" + owner.getId();
	}

	@GetMapping("/owners/find")
	public String initFindForm() {
		return "owners/findOwners";
	}

	@GetMapping("/owners")
	public String processFindForm(@RequestParam(defaultValue = "1") int page, Owner owner, BindingResult result,
			Model model) {
		String lastName = owner.getLastName() == null ? "" : owner.getLastName();
		Page<Owner> found = owners.findByLastNameStartingWith(lastName, page);
		if (found.isEmpty()) {
			result.rejectValue("lastName", "notFound", "not found");
			return "owners/findOwners";
		}
		if (found.getTotalElements() == 1) {
			return "redirect:/owners/" + found.iterator().next().getId();
		}
		List<Owner> list = found.getContent();
		model.addAttribute("listOwners", list);
		return "owners/ownersList";
	}

	@GetMapping("/owners/{ownerId}/edit")
	public String initUpdateOwnerForm() {
		return OWNER_FORM;
	}

	@PostMapping("/owners/{ownerId}/edit")
	public String processUpdateOwnerForm(@Valid Owner owner, BindingResult result, @PathVariable("ownerId") int ownerId) {
		if (result.hasErrors()) {
			return OWNER_FORM;
		}
		owner.setId(ownerId);
		owners.save(owner);
		return "redirect:/owners/{ownerId}";
	}

	// @DeleteMapping("/owners/{ownerId}")
	// public String deleteOwner(@PathVariable int ownerId) { ... }

	@GetMapping("/owners/{ownerId}")
	public ModelAndView showOwner(@PathVariable("ownerId") int ownerId) {
		ModelAndView mav = new ModelAndView("owners/ownerDetails");
		mav.addObject(owners.findById(ownerId).orElseThrow());
		return mav;
	}

}
