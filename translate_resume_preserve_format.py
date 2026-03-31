import copy
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path


W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
ET.register_namespace("w", W_NS)


SOURCE = Path("/Users/machenyang/Desktop/硬件简历.docx")
TARGET = Path("/Users/machenyang/Desktop/English_Resume_Preserve_Format.docx")


REPLACEMENTS = {
    0: "Resume",
    2: "Profile",
    3: "Name: Chenyang Ma",
    4: "",
    5: "Age: 21",
    6: "Phone: 13887566988",
    7: "Email: 2871411184@qq.com",
    8: "Education",
    9: "Sep 2022 - Jun 2026",
    10: "                                Southwest Minzu University                       Automation, Honors Engineer Program / B.Eng.",
    11: "Relevant Courses: ",
    12: "Analog Electronics, Digital Electronics, MCU Principles and Interfaces, Microcomputer Principles, Power Electronics, Sensors and Detection Technology",
    13: "GPA 3.508/4.0 (Ranked ",
    14: "11",
    15: "/118); University 2nd/3rd-Class Scholarships; Outstanding Student (Top 10%); 1 EI conference paper",
    16: ", ",
    17: "CET-6",
    18: "Internship Experience",
    19: "2025.",
    20: "09",
    21: " - ",
    22: "Present",
    24: "HIT Research Institute Sichuan",
    27: "Intern",
    28: "Worked on the hardware platform of an AI desktop chatbot; designed circuits for ESP32-S3 control, power management, audio I/O, display interfaces, and actuator driving.",
    29: "Completed schematic cleanup and PCB layout, optimizing placement, connector positions, routing density, and power loops based on mechanical constraints.",
    30: "Improved partitioning and anti-interference design for microphone, amplifier, and servo-drive modules by refining ground return paths, decoupling, and interface connections.",
    31: "Participated in first-board soldering, power-on testing, and fault analysis; assisted firmware debugging for UART communication, display driving, voice links, and motion control.",
    32: "Helped prepare BOM, Gerber, assembly files, and debug records, forming a complete board-level development workflow.",
    33: "2025.06-2025.07                                 HuaQingYuanJian                                       Intern",
    34: "Participated in STM32 control-board debugging, verifying motor drives, power modules, serial interfaces, and sensor peripheral connections.",
    35: "Assisted in analyzing abnormalities during power-up, drive switching, and signal acquisition by measuring voltage, current, and key-node waveforms.",
    36: "Supported prototype soldering, cable harness connection, interface continuity checks, and whole-system joint debugging, with test records archived.",
    37: "Project Experience",
    38: "2025                                    ",
    39: "Compact Robot Dog Multi-Board Hardware System",
    40: "Tech Stack",
    41: ": ",
    42: "ESP32, 4-layer PCB, multi-board interconnect design, servo drive, power management, audio circuits",
    43: "Responsibilities",
    44: ": ",
    45: "Defined the overall hardware architecture; completed functional partitioning and interface design for the main control board, servo driver board, and audio board; designed the ESP32 schematic and 4-layer PCB.",
    46: "Results",
    47: ": ",
    48: "Completed development and joint debugging of three core boards, establishing a multi-board connection scheme and improving power stability and subsystem coordination.",
    49: "2025                                   ",
    50: " ",
    51: "Intelligent AI Desktop Chatbot",
    52: "Tech Stack",
    53: ": ",
    54: "FreeRTOS, audio circuits, display interfaces, motor drives, schematic design, PCB layout",
    55: "Responsibilities",
    56: ": ",
    57: "Designed the robot main control board for control, power, audio I/O, display interfaces, and actuator driving; optimized layout and routing to reduce audio noise, power ripple, and actuator interference.",
    58: "Results",
    59: ": ",
    60: "Completed the full process from schematic and PCB design to first-board debugging; after optimization, system stability improved and the first-generation product received orders.",
    61: "2024                                   ",
    62: "Three-DOF Stepper Motor Logic Circuit Controller",
    63: "Tech Stack",
    64: ": ",
    65: "STM32, L298N driver, optocoupler + RC noise suppression, Keil, schematic design, PCB design",
    66: "Responsibilities",
    67: ": ",
    68: "Led the controller hardware architecture design, covering the MCU minimum system, motor drive, power input, isolation/protection, and control interfaces; completed schematic capture and PCB layout with EMI optimization.",
    69: "Results",
    70: ": ",
    71: "Achieved stable multi-axis drive and logic control, with step error within +/-5% and command latency below 50 ms.",
    72: "Awards",
    73: "First Prize, 2025 University Student Robotics Algorithm Competition",
    74: "Provincial Second Prize, Computer Design Competition",
    75: "Honorable Mention, National University Algorithm Challenge",
    76: "Skills",
    77: "Proficient in JLCEDA and Altium Designer, with schematic capture and PCB design capability",
    78: "Proficient in 1",
    79: "-6 layer PCB design and development of power, driver, and interface circuits",
    80: "Familiar with STM32/ESP32 platforms and common interfaces including UART, I2C, SPI, and PWM",
    81: "Board-level debugging experience; proficient with multimeters, oscilloscopes, and logic analyzers",
    82: "Familiar with C, Keil, ESP-IDF, FreeRTOS, and Git",
}


def main() -> None:
    with zipfile.ZipFile(SOURCE, "r") as src_zip:
        xml_bytes = src_zip.read("word/document.xml")
        root = ET.fromstring(xml_bytes)
        text_nodes = list(root.iter(f"{{{W_NS}}}t"))

        for index, replacement in REPLACEMENTS.items():
            if index >= len(text_nodes):
                raise IndexError(f"text node index out of range: {index}")
            text_nodes[index].text = replacement

        new_xml = ET.tostring(root, encoding="utf-8", xml_declaration=True)

        with zipfile.ZipFile(TARGET, "w") as dst_zip:
            for item in src_zip.infolist():
                data = new_xml if item.filename == "word/document.xml" else src_zip.read(item.filename)
                cloned = copy.copy(item)
                dst_zip.writestr(cloned, data)


if __name__ == "__main__":
    main()
