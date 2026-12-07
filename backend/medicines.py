"""A short list of medicine NAMES used to autocomplete the prescription form.

Names only. The app never suggests a medicine, a strength or a dose: the doctor types those.
Doctors can also type any medicine that is not in this list.
"""

MEDICINES = sorted({
    # pain / inflammation
    "Paracetamol", "Ibuprofen", "Diclofenac", "Aceclofenac", "Naproxen", "Etoricoxib", "Tramadol",
    "Aceclofenac + Paracetamol", "Diclofenac gel (topical)",
    # muscle relaxants / nerve pain
    "Thiocolchicoside", "Chlorzoxazone", "Pregabalin", "Gabapentin", "Methylcobalamin",
    # bone health
    "Calcium carbonate + Vitamin D3", "Cholecalciferol (Vitamin D3)", "Alendronate", "Calcitriol",
    # stomach protection / nausea
    "Pantoprazole", "Omeprazole", "Rabeprazole", "Ondansetron", "Domperidone",
    # antibiotics
    "Amoxicillin + Clavulanic acid", "Cefuroxime", "Cephalexin", "Azithromycin", "Doxycycline",
    # allergy / steroid
    "Cetirizine", "Levocetirizine", "Prednisolone",
    # common long-term
    "Metformin", "Amlodipine", "Telmisartan", "Atorvastatin", "Aspirin", "Levothyroxine",
    # supplements
    "Ferrous sulfate", "Folic acid", "Multivitamin",
})

FORMS = ["Tablet", "Capsule", "Syrup", "Injection", "Gel / ointment", "Drops", "Sachet", "Other"]

FREQUENCIES = [
    "Once a day (morning)", "Once a day (night)", "Twice a day", "Three times a day",
    "Four times a day", "Every 6 hours", "When needed (SOS)", "Once a week",
]
